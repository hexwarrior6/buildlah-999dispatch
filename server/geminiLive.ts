import { GoogleGenAI, Modality, Type } from '@google/genai';
import type { WebSocket } from 'ws';
import { SCENARIO_MAP } from '../shared/scenarios.js';
import type { FactId } from '../shared/types.js';

const VALID_FACT_IDS = new Set<FactId>([
  'location',
  'incident_type',
  'casualties',
  'hazards',
]);

export interface ClientWsMessage {
  type: 'start' | 'audio' | 'audio_end' | 'text' | 'stop';
  incidentId?: string;
  knownFacts?: FactId[];
  resume?: boolean;
  data?: string;
  text?: string;
}

export function attachLiveCallSession(clientWs: WebSocket, apiKey: string, model: string) {
  let liveSession: Awaited<ReturnType<GoogleGenAI['live']['connect']>> | null = null;
  let closed = false;

  const sendToClient = (payload: Record<string, unknown>) => {
    if (!closed && clientWs.readyState === clientWs.OPEN) {
      clientWs.send(JSON.stringify(payload));
    }
  };

  const closeGemini = () => {
    if (liveSession) {
      try {
        liveSession.close();
      } catch {
        // Ignore close race
      }
      liveSession = null;
    }
  };

  clientWs.on('close', () => {
    closed = true;
    closeGemini();
  });

  clientWs.on('message', async (raw) => {
    let msg: ClientWsMessage;
    try {
      msg = JSON.parse(raw.toString()) as ClientWsMessage;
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

      const incidentId = msg.incidentId ?? '';
      const scenario = SCENARIO_MAP[incidentId];
      if (!scenario) {
        sendToClient({ type: 'error', message: `Unknown incident scenario: ${incidentId}` });
        return;
      }

      if (!apiKey) {
        sendToClient({
          type: 'error',
          message:
            'GEMINI_API_KEY is not configured on the server. Add it to .env.local or use Text Simulation Mode.',
        });
        return;
      }

      try {
        sendToClient({ type: 'status', status: 'connecting' });
        const ai = new GoogleGenAI({ apiKey });

        const knownList = (msg.knownFacts ?? []).filter((f) => VALID_FACT_IDS.has(f));
        const resumeNote =
          knownList.length > 0
            ? `\n\nALREADY DISCLOSED TO OPERATOR (do not repeat unless asked): ${knownList.join(', ')}.`
            : '';

        const reportFactTool = {
          name: 'report_disclosed_fact',
          description:
            'Record a critical incident fact as soon as you (the caller) disclose it to the emergency operator.',
          parameters: {
            type: Type.OBJECT,
            properties: {
              fact_id: {
                type: Type.STRING,
                enum: ['location', 'incident_type', 'casualties', 'hazards'],
                description: 'Which structured fact category was just disclosed.',
              },
              summary: {
                type: Type.STRING,
                description: 'Concise factual summary of what was disclosed.',
              },
            },
            required: ['fact_id', 'summary'],
          },
        };

        const session = await ai.live.connect({
          model,
          config: {
            responseModalities: [Modality.AUDIO],
            systemInstruction: {
              parts: [{ text: scenario.systemPrompt + resumeNote }],
            },
            speechConfig: {
              voiceConfig: {
                prebuiltVoiceConfig: {
                  voiceName: scenario.voiceName,
                },
              },
            },
            inputAudioTranscription: {},
            outputAudioTranscription: {},
            tools: [{ functionDeclarations: [reportFactTool] }],
          },
          callbacks: {
            onopen: () => {
              sendToClient({
                type: 'status',
                status: 'connected',
                model,
                voice: scenario.voiceName,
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
                        mimeType: part.inlineData.mimeType ?? 'audio/pcm;rate=24000',
                      });
                    }
                  }
                }

                if (content.inputTranscription?.text) {
                  sendToClient({
                    type: 'transcript',
                    speaker: 'operator',
                    text: content.inputTranscription.text,
                  });
                }

                if (content.outputTranscription?.text) {
                  sendToClient({
                    type: 'transcript',
                    speaker: 'caller',
                    text: content.outputTranscription.text,
                  });
                }

                if (content.turnComplete) {
                  sendToClient({ type: 'turn_complete' });
                }
              }

              if (response.toolCall?.functionCalls?.length) {
                const responses = [];
                for (const call of response.toolCall.functionCalls) {
                  if (call.name === 'report_disclosed_fact') {
                    const args = (call.args ?? {}) as Record<string, unknown>;
                    const rawFactId = String(args.fact_id ?? '') as FactId;
                    const summary = String(args.summary ?? '').trim();
                    const ok = VALID_FACT_IDS.has(rawFactId);

                    if (ok) {
                      sendToClient({
                        type: 'fact',
                        incidentId: scenario.id,
                        factId: rawFactId,
                        summary,
                      });
                    }

                    responses.push({
                      id: call.id,
                      name: call.name,
                      response: ok
                        ? { recorded: true, note: 'Logged on dispatch board. Continue naturally.' }
                        : { recorded: false, error: 'Unknown fact_id' },
                    });
                  }
                }

                if (responses.length > 0 && liveSession) {
                  liveSession.sendToolResponse({ functionResponses: responses });
                }
              }
            },
            onerror: (err) => {
              const message =
                err instanceof Error ? err.message : 'Gemini Live connection error.';
              sendToClient({ type: 'error', message });
            },
            onclose: () => {
              sendToClient({ type: 'status', status: 'disconnected' });
            },
          },
        });

        if (closed) {
          session.close();
          return;
        }

        liveSession = session;

        // Cue the caller to speak first as soon as the operator picks up the line
        const cue = msg.resume
          ? '[The emergency operator just resumed your call from hold. Briefly check if they are still there.]'
          : `[The emergency operator just answered your ${scenario.hotline} call. Immediately speak your frantic opening line similar to: "${scenario.openingLine}" Do not reveal your exact address yet unless asked.]`;

        session.sendClientContent({
          turns: [{ role: 'user', parts: [{ text: cue }] }],
          turnComplete: true,
        });
      } catch (err) {
        const message =
          err instanceof Error
            ? err.message
            : 'Failed to open Gemini Live session. Check GEMINI_API_KEY and model access.';
        sendToClient({ type: 'error', message });
      }
      return;
    }

    if (!liveSession) return;

    if (msg.type === 'audio' && msg.data) {
      liveSession.sendRealtimeInput({
        audio: {
          data: msg.data,
          mimeType: 'audio/pcm;rate=16000',
        },
      });
    } else if (msg.type === 'audio_end') {
      liveSession.sendRealtimeInput({ audioStreamEnd: true });
    } else if (msg.type === 'text' && msg.text?.trim()) {
      liveSession.sendRealtimeInput({ text: msg.text.trim() });
    }
  });
}
