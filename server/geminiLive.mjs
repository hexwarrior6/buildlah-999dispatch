import { readFileSync } from 'node:fs';
import { GoogleGenAI, Modality, Type } from '@google/genai';
import { WebSocketServer } from 'ws';
import {
  DEFAULT_GEMINI_LIVE_MODEL,
  DEFAULT_GEMINI_VOICE_NAME,
  buildCallerSystemPrompt,
  buildRadioSystemPrompt,
  getScenarioProfile,
  isAllowedOrigin,
} from './voiceProviders.mjs';

const lines = JSON.parse(
  readFileSync(new URL('../src/demo/lines.json', import.meta.url), 'utf8'),
);

const VALID_FACT_IDS = new Set(['location', 'smoke', 'breathing']);

export function attachGeminiLiveSession(
  clientWs,
  env = {},
  createClient = (apiKey) => new GoogleGenAI({ apiKey }),
) {
  const apiKey = env.GEMINI_API_KEY || '';
  const model = env.GEMINI_LIVE_MODEL || DEFAULT_GEMINI_LIVE_MODEL;
  const voiceName = env.GEMINI_VOICE_NAME || DEFAULT_GEMINI_VOICE_NAME;

  let liveSession = null;
  let closed = false;

  const sendToClient = (payload) => {
    if (!closed && clientWs.readyState === clientWs.OPEN) {
      clientWs.send(JSON.stringify(payload));
    }
  };

  const closeGemini = () => {
    if (!liveSession) return;
    try {
      liveSession.close();
    } catch {
      // Ignore close race
    }
    liveSession = null;
  };

  clientWs.on('close', () => {
    closed = true;
    closeGemini();
  });

  clientWs.on('message', async (raw) => {
    let msg;
    try {
      msg = JSON.parse(raw.toString());
    } catch {
      sendToClient({ type: 'error', message: 'Invalid JSON packet.' });
      return;
    }

    if (msg.type === 'stop') {
      closeGemini();
      sendToClient({ type: 'status', status: 'disconnected' });
      return;
    }

    if (msg.type === 'start') {
      closeGemini();
      if (!apiKey) {
        sendToClient({
          type: 'error',
          message: 'GEMINI_API_KEY is not configured on the server.',
        });
        return;
      }

      const mode = msg.mode === 'radio' ? 'radio' : 'caller';
      const profile = getScenarioProfile(msg.scenarioId);
      const validFacts = new Set(profile.factIds);
      const sessionVoice = mode === 'radio' ? 'Charon' : profile.voice || voiceName;
      const known = Array.isArray(msg.known)
        ? msg.known.filter((id) => validFacts.has(id))
        : [];
      const history = typeof msg.history === 'string' ? msg.history : '';
      const resume = Boolean(msg.resume);

      const recordFactTool = {
        name: 'record_fact',
        description:
          'Silently record a critical emergency fact as soon as you disclose it to the emergency operator.',
        parameters: {
          type: Type.OBJECT,
          properties: {
            fact_id: {
              type: Type.STRING,
              enum: profile.factIds,
              description: 'Which fact was just disclosed.',
            },
          },
          required: ['fact_id'],
        },
      };

      const dispatchUnitsTool = {
        name: 'dispatch_units',
        description:
          'Dispatch one or more emergency units to the current incident via the deterministic game engine.',
        parameters: {
          type: Type.OBJECT,
          properties: {
            unit_ids: {
              type: Type.ARRAY,
              items: { type: Type.STRING },
              description:
                'Specific callsigns requested by Control (e.g. ["F-06", "M-03"]).',
            },
            unit_types: {
              type: Type.ARRAY,
              items: {
                type: Type.STRING,
                enum: [
                  'police',
                  'traffic_police',
                  'fire',
                  'ambulance',
                  'red_rhino',
                  'rescue',
                ],
              },
              description:
                'Unit types requested by Control when specific callsigns are not named (e.g. ["fire", "ambulance"]).',
            },
            medical_note: {
              type: Type.BOOLEAN,
              description:
                'True if Control relayed a patient/breathing/injury warning for medics.',
            },
          },
        },
      };

      const systemText =
        mode === 'radio'
          ? buildRadioSystemPrompt(msg.radioContext || {})
          : buildCallerSystemPrompt({
              scenarioId: msg.scenarioId,
              known,
              history,
            });
      const tools =
        mode === 'radio'
          ? [{ functionDeclarations: [dispatchUnitsTool] }]
          : [{ functionDeclarations: [recordFactTool] }];

      try {
        sendToClient({ type: 'status', status: 'connecting' });
        const ai = createClient(apiKey);
        const session = await ai.live.connect({
          model,
          config: {
            responseModalities: [Modality.AUDIO],
            systemInstruction: {
              parts: [{ text: systemText }],
            },
            speechConfig: {
              voiceConfig: {
                prebuiltVoiceConfig: {
                  voiceName: sessionVoice,
                },
              },
            },
            inputAudioTranscription: {},
            outputAudioTranscription: {},
            realtimeInputConfig: {
              automaticActivityDetection: {
                prefixPaddingMs: 120,
                silenceDurationMs: 450,
              },
            },
            tools,
          },
          callbacks: {
            onopen: () => {
              sendToClient({
                type: 'status',
                status: 'connected',
                model,
                voice: sessionVoice,
              });
            },
            onmessage: (response) => {
              const content = response.serverContent;
              if (content) {
                if (content.interrupted) {
                  sendToClient({ type: 'interrupted' });
                }

                if (content.modelTurn?.parts) {
                  for (const part of content.modelTurn.parts) {
                    if (part.inlineData?.data) {
                      sendToClient({
                        type: 'audio',
                        data: part.inlineData.data,
                        mimeType:
                          part.inlineData.mimeType || 'audio/pcm;rate=24000',
                      });
                    }
                  }
                }

                if (content.interimInputTranscription?.text) {
                  sendToClient({
                    type: 'interim_transcript',
                    operator: true,
                    text: content.interimInputTranscription.text,
                  });
                }

                if (content.inputTranscription?.text) {
                  sendToClient({
                    type: 'transcript',
                    operator: true,
                    text: content.inputTranscription.text,
                  });
                }

                if (content.outputTranscription?.text) {
                  sendToClient({
                    type: 'transcript',
                    operator: false,
                    text: content.outputTranscription.text,
                  });
                }

                if (content.turnComplete) {
                  sendToClient({ type: 'turn_complete' });
                }
              }

              if (response.toolCall?.functionCalls?.length) {
                const functionResponses = [];
                for (const call of response.toolCall.functionCalls) {
                  if (call.name === 'record_fact') {
                    const factId = String(call.args?.fact_id || '');
                    const ok = validFacts.has(factId);
                    if (ok) {
                      sendToClient({ type: 'fact', factId });
                    }
                    functionResponses.push({
                      id: call.id,
                      name: call.name,
                      response: ok
                        ? {
                            result:
                              'Recorded. Continue naturally without repeating it.',
                          }
                        : { error: 'Fact unavailable.' },
                    });
                  } else if (call.name === 'dispatch_units') {
                    // Forward to client deterministic game engine; client replies with tool_result
                    sendToClient({
                      type: 'dispatch_request',
                      callId: call.id,
                      unitIds: Array.isArray(call.args?.unit_ids)
                        ? call.args.unit_ids.map(String)
                        : [],
                      unitTypes: Array.isArray(call.args?.unit_types)
                        ? call.args.unit_types.map(String)
                        : [],
                      medicalNote: Boolean(call.args?.medical_note),
                    });
                  }
                }
                if (functionResponses.length && liveSession) {
                  liveSession.sendToolResponse({ functionResponses });
                }
              }
            },
            onerror: (event) => {
              sendToClient({
                type: 'error',
                message:
                  event?.message ||
                  'The caller connection failed. Retry or choose dialogue options.',
              });
            },
            onclose: () => {
              liveSession = null;
              sendToClient({ type: 'status', status: 'disconnected' });
            },
          },
        });

        if (closed) {
          session.close();
          return;
        }
        liveSession = session;

        if (!resume) {
          const introText =
            mode === 'radio'
              ? '[Field Radio Net connected. Give a very brief 4-word radio check-in like: "Radio net standing by, Control."]'
              : `[${profile.channel} emergency line connected. Speak your opening plea naturally and urgently, similar to: "` +
                (profile.opening || lines.opening[1]) +
                '"]';
          session.sendClientContent({
            turns: [
              {
                role: 'user',
                parts: [{ text: introText }],
              },
            ],
            turnComplete: true,
          });
        }
      } catch (err) {
        sendToClient({
          type: 'error',
          message:
            err instanceof Error
              ? err.message
              : 'Could not open the Gemini Live session.',
        });
      }
      return;
    }

    if (msg.type === 'audio' && liveSession && typeof msg.data === 'string') {
      try {
        liveSession.sendRealtimeInput({
          audio: {
            data: msg.data,
            mimeType: 'audio/pcm;rate=16000',
          },
        });
      } catch {
        // Ignore transient write errors while closing
      }
      return;
    }

    if (msg.type === 'tool_result' && liveSession && msg.callId) {
      try {
        liveSession.sendToolResponse({
          functionResponses: [
            {
              id: String(msg.callId),
              name: String(msg.name || 'dispatch_units'),
              response: msg.response || { result: 'Done.' },
            },
          ],
        });
      } catch {
        // Ignore transient write errors
      }
      return;
    }

    if (msg.type === 'context_event' && liveSession && typeof msg.text === 'string') {
      try {
        liveSession.sendClientContent({
          turns: [
            {
              role: 'user',
              parts: [{ text: msg.text.slice(0, 500) }],
            },
          ],
          turnComplete: true,
        });
      } catch {
        // Ignore transient write errors
      }
      return;
    }

    if (msg.type === 'audio_end' && liveSession) {
      try {
        liveSession.sendRealtimeInput({ audioStreamEnd: true });
      } catch {
        // Ignore
      }
    }
  });
}

export function attachGeminiLiveUpgrade(
  httpServer,
  env = {},
  { path = '/api/voice/demo/gemini-live', createClient } = {},
) {
  if (!httpServer) return null;
  const wss = new WebSocketServer({ noServer: true });

  wss.on('connection', (ws) => {
    attachGeminiLiveSession(ws, env, createClient);
  });

  httpServer.on('upgrade', (request, socket, head) => {
    const route = request.url?.split('?')[0];
    if (route !== path) return;

    if (!isAllowedOrigin(request.headers, env)) {
      socket.write('HTTP/1.1 403 Forbidden\r\n\r\n');
      socket.destroy();
      return;
    }

    wss.handleUpgrade(request, socket, head, (ws) => {
      wss.emit('connection', ws, request);
    });
  });

  return wss;
}
