"""OpenAI-compatible chat gateway with validated structured output."""

from __future__ import annotations

import json
import time
from dataclasses import dataclass
from typing import Generic, TypeVar

from openai import AsyncOpenAI, OpenAI
from pydantic import BaseModel, ValidationError

from config.settings import get_llm_key, get_model, get_settings
from core.errors import BudgetExceededError, LLMGatewayError, StructuredOutputError

T = TypeVar("T", bound=BaseModel)


@dataclass
class LLMResult:
    text: str
    prompt_tokens: int = 0
    completion_tokens: int = 0
    reasoning_tokens: int = 0
    latency_ms: int = 0
    cache_hit: bool = False
    model: str = ""


class LLMGateway(Generic[T]):
    def __init__(
        self, api_key: str, base_url: str = "https://integrate.api.nvidia.com/v1",
        timeout: float = 45, max_retries: int = 0, thinking_enabled: bool = False,
        model: str | None = None,
    ) -> None:
        self.client = OpenAI(api_key=api_key, base_url=base_url, timeout=timeout, max_retries=max_retries)
        self.async_client = AsyncOpenAI(api_key=api_key, base_url=base_url, timeout=timeout, max_retries=max_retries)
        self.model = model or get_model("default")
        self.thinking_enabled = thinking_enabled
        self.call_count = 0
        self.cache: dict[str, LLMResult] = {}

    def _payload(self, messages: list[dict[str, str]], max_tokens: int, thinking: bool,
                 temperature: float) -> dict:
        return {
            "model": self.model, "messages": messages, "max_tokens": max_tokens,
            "temperature": temperature,
            "extra_body": {"chat_template_kwargs": {"enable_thinking": thinking or self.thinking_enabled}},
        }

    def _check_budget(self) -> None:
        if self.call_count >= get_settings().MAX_LLM_CALLS_PER_RUN:
            raise BudgetExceededError("Maximum model calls for this run exceeded.")
        self.call_count += 1

    def _result(self, response, start: float) -> LLMResult:
        usage = response.usage
        return LLMResult(
            text=response.choices[0].message.content or "",
            prompt_tokens=getattr(usage, "prompt_tokens", 0) or 0,
            completion_tokens=getattr(usage, "completion_tokens", 0) or 0,
            latency_ms=round((time.monotonic() - start) * 1000), model=self.model,
        )

    def complete(
        self, messages: list[dict[str, str]], *, max_tokens: int = 800, thinking: bool = False,
        cache: bool = True, agent: str = "", step: str = "", temperature: float = 0,
    ) -> LLMResult:
        payload = self._payload(messages, max_tokens, thinking, temperature)
        key = json.dumps(payload, sort_keys=True)
        if cache and key in self.cache:
            return self.cache[key]
        self._check_budget()
        start = time.monotonic()
        try:
            result = self._result(self.client.chat.completions.create(**payload), start)
        except Exception as exc:
            raise LLMGatewayError(str(exc)) from exc
        if cache:
            self.cache[key] = result
        return result

    async def acomplete(
        self, messages: list[dict[str, str]], *, max_tokens: int = 800, thinking: bool = False,
        cache: bool = True, agent: str = "", step: str = "", temperature: float = 0,
    ) -> LLMResult:
        payload = self._payload(messages, max_tokens, thinking, temperature)
        key = json.dumps(payload, sort_keys=True)
        if cache and key in self.cache:
            return self.cache[key]
        self._check_budget()
        start = time.monotonic()
        try:
            result = self._result(await self.async_client.chat.completions.create(**payload), start)
        except Exception as exc:
            raise LLMGatewayError(str(exc)) from exc
        if cache:
            self.cache[key] = result
        return result

    @staticmethod
    def _parse(result: LLMResult, schema: type[T]) -> T:
        text = result.text[result.text.find("{"):result.text.rfind("}") + 1]
        try:
            return schema.model_validate_json(text)
        except ValidationError as exc:
            raise StructuredOutputError("The model returned invalid structured output.") from exc

    @staticmethod
    def _repair(messages: list[dict[str, str]], result: LLMResult) -> list[dict[str, str]]:
        return [
            *messages, {"role": "assistant", "content": result.text},
            {"role": "user", "content": "Return a corrected JSON object matching the requested schema."},
        ]

    def complete_json(self, messages: list[dict[str, str]], schema: type[T], **options) -> T:
        result = self.complete(messages, **options)
        try:
            return self._parse(result, schema)
        except StructuredOutputError:
            return self._parse(self.complete(self._repair(messages, result), **options), schema)

    async def acomplete_json(self, messages: list[dict[str, str]], schema: type[T], **options) -> T:
        result = await self.acomplete(messages, **options)
        try:
            return self._parse(result, schema)
        except StructuredOutputError:
            return self._parse(await self.acomplete(self._repair(messages, result), **options), schema)

    async def close(self) -> None:
        self.client.close()
        await self.async_client.close()


def _default_gateway(agent: str) -> LLMGateway:
    try:
        key = get_llm_key()
    except ValueError as exc:
        raise LLMGatewayError(str(exc)) from exc
    return LLMGateway(api_key=key, base_url=get_settings().NVIDIA_BASE_URL, model=get_model(agent))


def complete_json(prompt: str, *, schema: type[T], agent: str = "", **options) -> T:
    gateway = _default_gateway(agent)
    try:
        return gateway.complete_json([{"role": "user", "content": prompt}], schema, agent=agent, **options)
    finally:
        gateway.client.close()


async def acomplete_json(prompt: str, *, schema: type[T], agent: str = "", **options) -> T:
    gateway = _default_gateway(agent)
    try:
        return await gateway.acomplete_json([{"role": "user", "content": prompt}], schema, agent=agent, **options)
    finally:
        await gateway.close()
