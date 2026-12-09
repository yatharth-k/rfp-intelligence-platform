"""Read HTML bid pages as text without losing structure or short field values."""

from __future__ import annotations

import hashlib
from pathlib import Path

from bs4 import BeautifulSoup

from schemas import Block, Page, ParsedDocument


def parse_html(path: Path, cfg=None) -> ParsedDocument:
    content = path.read_bytes()
    soup = BeautifulSoup(content, "lxml")
    title_node = soup.find("h1") or soup.find("title")
    title = title_node.get_text(" ", strip=True) if title_node else None
    for node in soup.select("script, style, nav, header, footer, form, noscript, svg, [hidden]"):
        node.decompose()
    for node in soup.select(".cookie-banner, .cookie-bar, #cookie-banner, #cookie-bar"):
        node.decompose()

    main = soup.find("main") or soup.select_one('[role="main"]') or soup.body or soup
    blocks: list[Block] = []
    for element in main.find_all(["h1", "h2", "h3", "h4", "p", "li", "tr", "dt"]):
        if element.find_parent(["li", "tr"]):
            continue
        kind = "paragraph"
        level = None
        if element.name == "tr":
            cells = [cell.get_text(" ", strip=True) for cell in element.find_all(["th", "td"], recursive=False)]
            text = (" | ".join(cells) if len(cells) != 2 else ": ".join(cells)).strip()
            kind = "table"
        elif element.name == "dt":
            value = element.find_next_sibling("dd")
            if value is None:
                continue
            text = f"{element.get_text(' ', strip=True)}: {value.get_text(' ', strip=True)}"
            kind = "key_value"
        else:
            text = element.get_text(" ", strip=True)
            if element.name.startswith("h"):
                kind = "heading"
                level = int(element.name[1])
        if text:
            blocks.append(Block(kind=kind, text=text, page=1, level=level))

    # Saved bid portals often use div/span pairs for terms and deadlines.
    visible = main.get_text("\n", strip=True)
    structured_chars = sum(len(block.text) for block in blocks)
    if structured_chars < len(visible) * 0.55:
        blocks = [Block(kind="paragraph", text=visible, page=1)] if visible else []

    return ParsedDocument(
        file_name=path.name, file_hash=hashlib.sha256(content).hexdigest()[:16],
        file_kind="html", doc_type="bid_page", title=title,
        pages=[Page(number=1, blocks=blocks, char_count=sum(len(block.text) for block in blocks),
                    flags=[] if blocks else ["empty"])],
    )
