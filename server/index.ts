import { createServer } from 'node:http';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { extname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import { WebSocketServer } from 'ws';
import { attachLiveCallSession } from './geminiLive.js';

// Load local env files for development (Cloud Run injects env vars directly)
dotenv.config({ path: '.env.local' });
dotenv.config();

const PORT = Number(process.env.PORT || 8080);
const GEMINI_API_KEY = process.env.GEMINI_API_KEY || '';
const GEMINI_LIVE_MODEL = process.env.GEMINI_LIVE_MODEL || 'gemini-3.8-live';

const __dirname = fileURLToPath(new URL('.', import.meta.url));
const DIST_DIR = resolve(__dirname, '../../dist');
const FALLBACK_DIST_DIR = resolve(process.cwd(), 'dist');
const STATIC_DIR = existsSync(DIST_DIR) ? DIST_DIR : FALLBACK_DIST_DIR;

const MIME_TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
};

const server = createServer((req, res) => {
  const urlPath = (req.url || '/').split('?')[0];

  if (urlPath === '/api/health' && req.method === 'GET') {
    res.writeHead(200, {
      'Content-Type': 'application/json',
      'Cache-Control': 'no-store',
    });
    res.end(
      JSON.stringify({
        ok: true,
        geminiConfigured: Boolean(GEMINI_API_KEY),
        model: GEMINI_LIVE_MODEL,
      }),
    );
    return;
  }

  // Serve built frontend static assets in production (Cloud Run single container)
  if (existsSync(STATIC_DIR)) {
    const safePath = urlPath === '/' ? '/index.html' : urlPath;
    const candidate = resolve(STATIC_DIR, '.' + safePath);
    if (candidate.startsWith(STATIC_DIR) && existsSync(candidate) && statSync(candidate).isFile()) {
      const ext = extname(candidate);
      res.writeHead(200, {
        'Content-Type': MIME_TYPES[ext] || 'application/octet-stream',
        'Cache-Control': ext === '.html' ? 'no-cache' : 'public, max-age=31536000, immutable',
      });
      res.end(readFileSync(candidate));
      return;
    }

    const indexHtml = join(STATIC_DIR, 'index.html');
    if (existsSync(indexHtml)) {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-cache' });
      res.end(readFileSync(indexHtml));
      return;
    }
  }

  res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8' });
  res.end('buildlah-999dispatch API server running. Run Vite dev server for frontend.');
});

const wss = new WebSocketServer({ server, path: '/ws/live' });

wss.on('connection', (ws) => {
  attachLiveCallSession(ws, GEMINI_API_KEY, GEMINI_LIVE_MODEL);
});

server.listen(PORT, '0.0.0.0', () => {
  console.log(
    `[999dispatch] Listening on http://0.0.0.0:${PORT} (Gemini Live: ${
      GEMINI_API_KEY ? GEMINI_LIVE_MODEL : 'UNCONFIGURED — set GEMINI_API_KEY'
    })`,
  );
});
