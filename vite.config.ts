import { defineConfig, loadEnv, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';

/* Vercel runs api/*.ts in production; `vite` alone would 404 them, so the
   dev server loads the same handlers and gives them the slice of Vercel's
   req/res they use (body, query, headers, status().json()). */
function apiFunctions(): Plugin {
  return {
    name: 'local-api-functions',
    apply: 'serve',
    config(_, { mode }) {
      Object.assign(process.env, loadEnv(mode, process.cwd(), ''));
    },
    configureServer(server) {
      server.middlewares.use(async (req, res, next) => {
        const url = new URL(req.url ?? '/', 'http://localhost');
        const match = /^\/api\/([a-z]+)$/.exec(url.pathname);
        if (!match) return next();

        let handler: (req: unknown, res: unknown) => Promise<unknown>;
        try {
          handler = (await server.ssrLoadModule(`/api/${match[1]}.ts`)).default;
        } catch {
          res.statusCode = 404;
          return res.end();
        }

        const chunks: Buffer[] = [];
        for await (const chunk of req) chunks.push(chunk as Buffer);
        const raw = Buffer.concat(chunks).toString('utf8');
        let body: unknown = raw || undefined;
        if (raw && req.headers['content-type']?.includes('application/json')) {
          try { body = JSON.parse(raw); } catch { body = raw; }
        }

        const vercelRes = Object.assign(res, {
          status(code: number) { res.statusCode = code; return vercelRes; },
          json(data: unknown) {
            res.setHeader('Content-Type', 'application/json');
            res.end(JSON.stringify(data));
          },
        });
        try {
          await handler(
            { method: req.method, headers: req.headers, body, query: Object.fromEntries(url.searchParams) },
            vercelRes,
          );
        } catch (error) {
          console.error(error);
          if (!res.writableEnded) { res.statusCode = 500; res.end(); }
        }
      });
    },
  };
}

// https://vitejs.dev/config/
export default defineConfig({
  plugins: [react(), apiFunctions()],
  build: {
    commonjsOptions: {
      transformMixedEsModules: true,
    },
  },
  optimizeDeps: {
    exclude: ['lucide-react'],
  },
  server: {
    port: 6001,
    hmr: {
      overlay: true
    }
  }
});
