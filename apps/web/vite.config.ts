import react from '@vitejs/plugin-react';
import { defineConfig, type Plugin } from 'vite';

function twinDevEndpoints(): Plugin {
  return {
    name: 'twin-dev-endpoints',
    configureServer(server) {
      server.middlewares.use('/health', (_req, res) => {
        const body = {
          status: 'ok',
          service: 'web',
          time: new Date().toISOString(),
        };
        res.statusCode = 200;
        res.setHeader('Content-Type', 'application/json');
        res.end(JSON.stringify(body));
      });
      server.middlewares.use('/config.js', (_req, res) => {
        const apiBaseUrl = process.env.API_PUBLIC_URL?.trim() || 'http://localhost:4000';
        res.statusCode = 200;
        res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
        res.end(`window.__TWIN_CONFIG__ = ${JSON.stringify({ apiBaseUrl })};`);
      });
    },
  };
}

export default defineConfig({
  plugins: [react(), twinDevEndpoints()],
  server: {
    port: Number(process.env.PORT ?? 5173),
    host: true,
  },
  build: {
    outDir: 'dist',
    sourcemap: true,
  },
});
