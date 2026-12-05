# What's Your Emergency? (`buildlah-999dispatch`)

A real-time, voice-driven Singapore emergency dispatch simulation game built from scratch for **JustBuildLah with Gemini 4 for Everyone**.

You act as a 999 / 995 emergency operator: answer live voice calls from panicked AI callers powered by **Gemini Live (`gemini-3.8-live`)**, uncover critical incident details through natural conversation (with real-time interruption / barge-in), and dispatch Police, Fire, and Ambulance units governed by a **strictly deterministic TypeScript game engine**.

## Why This Architecture Matters

- **Gemini Live plays the human caller**: Bidirectional 16kHz/24kHz PCM audio streaming over WebSockets, natural turn-taking and barge-in, distinct caller voices (`Kore`, `Puck`, `Charon`), live input/output audio transcription, and non-blocking Function Calling (`report_disclosed_fact`) to log facts as the caller reveals them.
- **Deterministic Game Engine owns all rules**: Located in `shared/engine.ts` (zero AI dependency, validated by Vitest unit tests). Gemini cannot arbitrarily decide whether a location is verified, whether a unit is available, or whether an incident is resolved.
- **Single-Container Google Cloud Run Deployment**: One Node 22 container serves both the Vite-built React frontend (`dist/`) and the `/ws/live` WebSocket relay while keeping `GEMINI_API_KEY` strictly server-side.

## Architecture

```mermaid
flowchart LR
  Mic[Browser Mic 16kHz PCM] -->|WebSocket /ws/live| Server[Node HTTP + WS Server]
  Server -->|@google/genai Live API| Gemini[Gemini 3.8 Live]
  Gemini -->|24kHz Audio + Transcripts| Server
  Gemini -->|Tool: report_disclosed_fact| Server
  Server --> UI[React + Zustand Dispatch Console]
  UI --> Engine[Deterministic Game Engine]
  Engine --> Map[Singapore Tactical Grid & Fleet]
```

## Run Locally

Requires Node.js 22+.

```sh
cp .env.example .env.local
# Put your GEMINI_API_KEY from Google AI Studio into .env.local

npm install
npm run dev
```

Open <http://localhost:5173>. Click **Answer Live Voice** (use headphones to avoid echo), or click **Text Sim** if testing without a microphone or API key.

## Verification

```sh
npm run typecheck
npm test
npm run build
```

## Deploy to Google Cloud Run

```sh
gcloud run deploy buildlah-999dispatch \
  --source . \
  --region asia-southeast1 \
  --allow-unauthenticated \
  --set-env-vars "GEMINI_API_KEY=YOUR_KEY,GEMINI_LIVE_MODEL=gemini-3.8-live"
```

## License

MIT — see [LICENSE](LICENSE).
