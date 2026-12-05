import {
  defineConfig,
  loadEnv,
  type PreviewServer,
  type ViteDevServer,
} from 'vite';
import { demoGateway } from './server/demo.mjs';
import { attachGeminiLiveUpgrade } from './server/geminiLive.mjs';

export default defineConfig(({ mode }) => {
  const voiceEnv = {
    ...loadEnv(mode, process.cwd(), ['ELEVENLABS_', 'GEMINI_', 'VOICE_']),
    ...process.env,
  };
  const gateway = demoGateway(voiceEnv);
  function install(server: ViteDevServer | PreviewServer) {
    server.middlewares.use((req, res, next) => {
      if (req.url?.startsWith('/api/voice/demo/')) void gateway(req, res);
      else next();
    });
    attachGeminiLiveUpgrade(server.httpServer, voiceEnv);
  }
  return {
    plugins: [
      {
        name: 'local-demo-voice',
        configureServer: install,
        configurePreviewServer: install,
      },
    ],
    server: {
      port: 5173,
      strictPort: true,
      proxy: { '/api/voice': 'http://127.0.0.1:5174' },
    },
  };
});
