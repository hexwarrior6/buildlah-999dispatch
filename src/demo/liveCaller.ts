import { openMicrophone } from '../audio/microphone';
import { audioFormat, decodeOutput, encodeInput } from '../audio/wire';
import { demoRequest } from './media';
import lines from './lines.json';

export type LiveSessionHandle = {
  sendContextEvent(text: string): void;
};

type Options = {
  signal: AbortSignal;
  mode?: 'caller' | 'radio';
  scenarioId: string;
  factIds: string[];
  radioContext?: {
    incidentLabel: string;
    locationConfirmed: boolean;
    availableUnits: { id: string; type: string }[];
    assignedUnits: { id: string; type: string; status: string }[];
    knownFacts: string[];
  };
  resume: boolean;
  history: string;
  known: string[];
  connected(): void;
  onHandle?(handle: LiveSessionHandle): void;
  onInterim?(operator: boolean, text: string): void;
  onActivity?(state: { userLevel: number; aiSpeaking: boolean }): void;
  transcript(operator: boolean, text: string): void;
  fact(id: string): boolean;
  onDispatchRequest?(req: {
    unitIds: string[];
    unitTypes: string[];
    medicalNote: boolean;
  }): { ok: boolean; summary: string };
  failed(message: string): void;
};

type CallerSessionInfo =
  | {
      provider: 'gemini';
      wsPath?: string;
      voice?: string;
    }
  | {
      provider?: 'elevenlabs';
      signedUrl: string;
      voiceId: string;
    };

function pcmFormatFromMime(mimeType?: string) {
  const rateMatch = typeof mimeType === 'string' ? /rate=(\d+)/.exec(mimeType) : null;
  const rate = rateMatch ? Number(rateMatch[1]) : 24000;
  return audioFormat('pcm_' + (Number.isFinite(rate) ? rate : 24000));
}

// Start from the Answer/Resume gesture so browsers can unlock the speaker.
export async function liveCaller(options: Options) {
  const { signal } = options;
  const context = new AudioContext();
  let mic: Awaited<ReturnType<typeof openMicrophone>> | undefined;
  let socket: WebSocket | undefined;
  let input: AudioWorkletNode | undefined;
  let output = audioFormat('pcm_16000');
  let playbackAt = 0;
  let lastUserLevel = 0;
  let lastActivityAt = 0;
  const sources = new Set<AudioBufferSourceNode>();
  const learned = new Set(options.known);
  let operatorSpoke = false;

  function emitActivity(userLevel = lastUserLevel) {
    lastUserLevel = userLevel;
    const now = performance.now();
    if (now - lastActivityAt < 70) return;
    lastActivityAt = now;
    options.onActivity?.({ userLevel, aiSpeaking: sources.size > 0 });
  }

  function silence() {
    for (const source of sources) {
      source.stop();
      source.disconnect();
    }
    sources.clear();
    playbackAt = 0;
    options.onActivity?.({ userLevel: lastUserLevel, aiSpeaking: false });
  }

  function playPcm(base64: string, format: ReturnType<typeof audioFormat>) {
    const { samples, rate } = decodeOutput(base64, format);
    if (!samples.length) return;
    const buffer = context.createBuffer(1, samples.length, rate);
    buffer.copyToChannel(samples, 0);
    const node = context.createBufferSource();
    node.buffer = buffer;
    node.connect(context.destination);
    const wasSilent = sources.size === 0;
    sources.add(node);
    if (wasSilent) {
      options.onActivity?.({ userLevel: lastUserLevel, aiSpeaking: true });
    }
    node.onended = () => {
      sources.delete(node);
      node.disconnect();
      if (sources.size === 0) {
        options.onActivity?.({ userLevel: lastUserLevel, aiSpeaking: false });
      }
    };
    const minStart = context.currentTime + 0.045;
    playbackAt = playbackAt < context.currentTime ? minStart : playbackAt;
    node.start(playbackAt);
    playbackAt += buffer.duration;
  }

  function close() {
    clearTimeout(timeout);
    signal.removeEventListener('abort', close);
    if (socket && socket.readyState < WebSocket.CLOSING) socket.close();
    mic?.close();
    input?.port.close();
    input?.disconnect();
    silence();
    if (context.state !== 'closed') void context.close().catch(() => {});
  }

  function fail(message: string) {
    if (!signal.aborted) options.failed(message);
  }

  const timeout = window.setTimeout(
    () =>
      fail('Could not open the live line. Retry or choose dialogue options.'),
    20000,
  );
  signal.addEventListener('abort', close, { once: true });

  const allowedFacts = new Set(
    options.factIds.length ? options.factIds : ['location', 'smoke', 'breathing'],
  );
  const learn = (id: string, requireOperatorSpeech = true) => {
    if (
      (requireOperatorSpeech && !operatorSpoke) ||
      !allowedFacts.has(id)
    )
      return false;
    if (!learned.has(id) && !options.fact(id)) return false;
    learned.add(id);
    return true;
  };

  function startMicStream(
    format: ReturnType<typeof audioFormat>,
    onChunk: (encoded: string) => void,
  ) {
    if (input || !mic) return;
    input = new AudioWorkletNode(context, 'voice-microphone', {
      channelCount: 1,
    });
    input.port.onmessage = ({ data: frame }: MessageEvent<Float32Array>) => {
      let sum = 0;
      for (let i = 0; i < frame.length; i += 4) {
        sum += frame[i] * frame[i];
      }
      const rms = Math.sqrt(sum / Math.max(1, frame.length / 4));
      emitActivity(Math.min(1, rms * 6));
      onChunk(encodeInput(frame, context.sampleRate, format));
    };
    context
      .createMediaStreamSource(mic.stream)
      .connect(input)
      .connect(context.destination);
    clearTimeout(timeout);
    options.connected();
  }

  try {
    await Promise.all([
      context.resume(),
      context.audioWorklet.addModule('/voice-microphone.js'),
      openMicrophone().then((device) => {
        if (signal.aborted) device.close();
        else mic = device;
      }),
    ]);
    signal.throwIfAborted();
    const info = (await (
      await demoRequest('caller-session', '{}', 'application/json', signal)
    ).json()) as CallerSessionInfo;
    signal.throwIfAborted();

    if (info.provider === 'gemini') {
      const protocol = window.location.protocol === 'https:' ? 'wss://' : 'ws://';
      const ws = new WebSocket(
        protocol +
          window.location.host +
          (info.wsPath || '/api/voice/demo/gemini-live'),
      );
      socket = ws;
      const inputFormat = audioFormat('pcm_16000');
      let pendingSpeaker: 'operator' | 'caller' | null = null;
      let pendingText = '';

      const flushTranscript = () => {
        const text = pendingText.replace(/\[[^\]]*\]/g, '').trim();
        if (pendingSpeaker && text) {
          const isOperator = pendingSpeaker === 'operator';
          if (isOperator) operatorSpoke = true;
          options.transcript(isOperator, text);
          if (!isOperator) {
            if (
              (/Maple Court/i.test(text) && /east lobby|Toa Payoh/i.test(text)) ||
              (/East Junction|Tampines/i.test(text) && /fare gate|exit|station/i.test(text)) ||
              (/Fern Link|Paya Lebar/i.test(text) && /crossing|road|junction/i.test(text)) ||
              (/Willow Court|Queenstown/i.test(text)) ||
              (/Orchard Fern|Bishan/i.test(text)) ||
              (/Lantern Market|Jurong East/i.test(text))
            ) {
              learn('location', false);
            }
            if (/smoke|corridor/i.test(text)) learn('smoke', false);
            if (/struggling to breathe|can'?t breathe|breath/i.test(text)) learn('breathing', false);
            if (/too weak|collapsed|awake/i.test(text)) learn('condition', false);
            if (/injured|hurt|still in the car/i.test(text)) learn('injury', false);
          }
        }
        pendingSpeaker = null;
        pendingText = '';
        options.onInterim?.(false, '');
      };

      const send = (packet: object) => {
        if (!signal.aborted && ws.readyState === WebSocket.OPEN)
          ws.send(JSON.stringify(packet));
      };

      ws.onopen = () => {
        options.onHandle?.({
          sendContextEvent(text: string) {
            send({ type: 'context_event', text });
          },
        });
        send({
          type: 'start',
          mode: options.mode || 'caller',
          scenarioId: options.scenarioId,
          radioContext: options.radioContext,
          resume: options.resume,
          known: options.known,
          history: options.history,
        });
      };

      ws.onmessage = ({ data }) => {
        if (signal.aborted) return;
        try {
          const msg = JSON.parse(data);
          switch (msg.type) {
            case 'status':
              if (msg.status === 'connected') {
                startMicStream(inputFormat, (encoded) => {
                  if (ws.bufferedAmount < 256000) {
                    send({ type: 'audio', data: encoded });
                  }
                });
              }
              break;
            case 'audio':
              if (typeof msg.data === 'string') {
                playPcm(msg.data, pcmFormatFromMime(msg.mimeType));
              }
              break;
            case 'interrupted':
              flushTranscript();
              silence();
              break;
            case 'interim_transcript': {
              const preview = String(msg.text || '').trim();
              if (preview) {
                if (msg.operator) operatorSpoke = true;
                options.onInterim?.(Boolean(msg.operator), preview);
              }
              break;
            }
            case 'transcript': {
              const speaker = msg.operator ? 'operator' : 'caller';
              const chunk = String(msg.text || '');
              if (!chunk) break;
              if (pendingSpeaker && pendingSpeaker !== speaker) {
                flushTranscript();
              }
              pendingSpeaker = speaker;
              pendingText += chunk;
              if (speaker === 'operator') operatorSpoke = true;
              const preview = pendingText.replace(/\[[^\]]*\]/g, '').trim();
              if (preview) {
                options.onInterim?.(speaker === 'operator', preview);
              }
              break;
            }
            case 'turn_complete':
              flushTranscript();
              break;
            case 'fact':
              if (typeof msg.factId === 'string') {
                learn(msg.factId, false);
              }
              break;
            case 'dispatch_request': {
              const res = options.onDispatchRequest?.({
                unitIds: Array.isArray(msg.unitIds) ? msg.unitIds : [],
                unitTypes: Array.isArray(msg.unitTypes) ? msg.unitTypes : [],
                medicalNote: Boolean(msg.medicalNote),
              }) ?? { ok: false, summary: 'Dispatch handler unavailable.' };
              send({
                type: 'tool_result',
                callId: msg.callId,
                name: 'dispatch_units',
                response: { ok: res.ok, result: res.summary },
              });
              break;
            }
            case 'error':
              fail(
                msg.message ||
                  'The caller connection failed. Retry or choose dialogue options.',
              );
              break;
          }
        } catch {
          fail(
            'The live line could not process the audio. Retry or choose dialogue options.',
          );
        }
      };

      ws.onerror = ws.onclose = () => {
        flushTranscript();
        fail('Live line disconnected. Retry or choose dialogue options.');
      };
      return;
    }

    // ElevenLabs ConvAI provider
    const ws = new WebSocket(info.signedUrl);
    socket = ws;
    const send = (packet: object) => {
      if (!signal.aborted && ws.readyState === WebSocket.OPEN)
        ws.send(JSON.stringify(packet));
    };
    ws.onopen = () =>
      send({
        type: 'conversation_initiation_client_data',
        conversation_config_override: {
          agent: {
            first_message: options.resume
              ? ''
              : '[out of breath] ' + lines.opening[1],
            prompt: {
              prompt: [
                'You are Nur Aina, a worried neighbour calling 995 in a fictional Singapore dispatch game. Speak natural English. Stay in character; never act as the operator. Answer one question at a time. Be frightened but intelligible. Hesitate when checking the building sign. Admit what you do not know.',
                'You only see smoke spreading into the corridor, cannot see its source, are at Maple Court in Toa Payoh by the east lobby, and your neighbour is struggling to breathe. Do not invent a street number, injury, cause or response. If asked the location, give the building and entrance together.',
                'When you tell the operator a fact, silently use record_fact with fact_id location, smoke or breathing. Never speak tool names. Do not dispatch units.',
                'Already recorded: ' +
                  options.known.join(', ') +
                  '. Recent exchange: ' +
                  options.history,
              ].join('\n'),
            },
          },
          tts: { voice_id: info.voiceId },
        },
      });
    ws.onmessage = ({ data }) => {
      if (signal.aborted) return;
      try {
        const msg = JSON.parse(data);
        switch (msg.type) {
          case 'conversation_initiation_metadata': {
            const meta = msg.conversation_initiation_metadata_event;
            const format = audioFormat(
              meta.user_input_audio_format ?? 'pcm_16000',
            );
            output = audioFormat(meta.agent_output_audio_format ?? 'pcm_16000');
            startMicStream(format, (encoded) => {
              if (ws.bufferedAmount < 256000)
                send({ user_audio_chunk: encoded });
            });
            break;
          }
          case 'audio': {
            playPcm(msg.audio_event.audio_base_64, output);
            break;
          }
          case 'interruption':
            silence();
            break;
          case 'user_transcript': {
            const text = msg.user_transcription_event?.user_transcript?.trim();
            if (text) {
              operatorSpoke = true;
              options.transcript(true, text);
            }
            break;
          }
          case 'agent_response': {
            const text = msg.agent_response_event?.agent_response
              ?.replace(/\[[^\]]*\]/g, '')
              .trim();
            if (text) {
              options.transcript(false, text);
              if (/Maple Court/i.test(text) && /east lobby/i.test(text))
                learn('location');
            }
            break;
          }
          case 'client_tool_call': {
            const tool = msg.client_tool_call;
            const ok =
              tool.tool_name === 'record_fact' &&
              learn(tool.parameters?.fact_id);
            send({
              type: 'client_tool_result',
              tool_call_id: tool.tool_call_id,
              is_error: !ok,
              result: ok
                ? 'Recorded. Continue without repeating it.'
                : 'Fact unavailable.',
            });
            break;
          }
          case 'ping':
            send({ type: 'pong', event_id: msg.ping_event.event_id });
            break;
          case 'error':
          case 'client_error':
            fail(
              'The caller connection failed. Retry or choose dialogue options.',
            );
            break;
        }
      } catch {
        fail(
          'The live line could not process the audio. Retry or choose dialogue options.',
        );
      }
    };
    ws.onerror = ws.onclose = () =>
      fail('Live line disconnected. Retry or choose dialogue options.');
  } catch (err) {
    fail(
      err instanceof DOMException && err.name === 'NotAllowedError'
        ? 'Microphone access was denied. Allow it and retry, or choose dialogue options.'
        : 'Live audio unavailable. Retry or choose dialogue options.',
    );
  }
}
