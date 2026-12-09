import { readFileSync } from 'node:fs';
import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';

function backendPort() {
  try {
    const port = Number(readFileSync(new URL('../.backend_port', import.meta.url), 'utf8').trim());
    if (Number.isInteger(port) && port > 0 && port <= 65535) return port;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
  }
  return 8000;
}

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), 'VITE_');
  const target = process.env.VITE_API_PROXY_TARGET || env.VITE_API_PROXY_TARGET
    || 'http://127.0.0.1:' + backendPort();
  const proxy = {
    '/api': {
      target,
      changeOrigin: true,
      rewrite: (path: string) => path.replace(/^\/api(?=\/|$)/, ''),
    },
  };

  return {
    plugins: [react()],
    server: { port: 3000, host: '127.0.0.1', proxy },
    preview: { host: '127.0.0.1', proxy },
    build: { outDir: 'dist', sourcemap: true },
  };
});
