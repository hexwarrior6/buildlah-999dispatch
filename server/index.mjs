import { createServer } from 'node:http';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { extname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import { demoGateway } from './demo.mjs';
import { attachGeminiLiveUpgrade } from './geminiLive.mjs';
import { voiceGateway } from './voice.mjs';
import { resolveVoiceConfig } from './voiceProviders.mjs';

// Load local env files for development (Cloud Run injects env vars directly)
dotenv.config({ path: '.env.local' });
dotenv.config();

const PORT = Number(process.env.PORT || 8080);
const HOST = process.env.HOST || '0.0.0.0';

const __dirname = fileURLToPath(new URL('.', import.meta.url));
const DIST_DIR = resolve(__dirname, '../dist');

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.geojson': 'application/geo+json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.ttf': 'font/ttf',
  '.woff2': 'font/woff2',
  '.txt': 'text/plain; charset=utf-8',
};

const handleVoice = voiceGateway();
const handleDemo = demoGateway(process.env);

const server = createServer((req, res) => {
  const urlPath = (req.url || '/').split('?')[0];

  if (urlPath === '/api/health' && req.method === 'GET') {
    const voice = resolveVoiceConfig(process.env);
    res.writeHead(200, {
      'Content-Type': 'application/json',
      'Cache-Control': 'no-store',
    });
    res.end(JSON.stringify({ ok: true, ...voice }));
    return;
  }

  if (urlPath.startsWith('/api/voice/demo/')) {
    void handleDemo(req, res);
    return;
  }

  if (urlPath.startsWith('/api/voice/')) {
    void handleVoice(req, res);
    return;
  }

  // Serve built frontend static assets in production (Cloud Run / Docker single container)
  if (existsSync(DIST_DIR)) {
    const safePath = urlPath === '/' ? '/index.html' : urlPath;
    const candidate = resolve(DIST_DIR, '.' + safePath);
    if (
      candidate.startsWith(DIST_DIR) &&
      existsSync(candidate) &&
      statSync(candidate).isFile()
    ) {
      const ext = extname(candidate).toLowerCase();
      res.writeHead(200, {
        'Content-Type': MIME_TYPES[ext] || 'application/octet-stream',
        'Cache-Control':
          ext === '.html' ? 'no-cache' : 'public, max-age=31536000, immutable',
      });
      res.end(readFileSync(candidate));
      return;
    }

    const indexHtml = join(DIST_DIR, 'index.html');
    if (existsSync(indexHtml)) {
      res.writeHead(200, {
        'Content-Type': 'text/html; charset=utf-8',
        'Cache-Control': 'no-cache',
      });
      res.end(readFileSync(indexHtml));
      return;
    }
  }

  res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8' });
  res.end('Voice gateway running. Build the frontend or run Vite dev server.');
});

attachGeminiLiveUpgrade(server, process.env);

server.listen(PORT, HOST, () => {
  const voice = resolveVoiceConfig(process.env);
  const displayHost = HOST === '0.0.0.0' ? 'localhost' : HOST;
  console.log(
    `[whats-your-emergency] Listening on http://${displayHost}:${PORT} (voice provider: ${
      voice.provider ?? 'offline/scripted'
    })`,
  );
});
