import { openMicrophone } from '../audio/microphone';
import { audioFormat, decodeOutput, encodeInput } from '../audio/wire';
import { demoRequest } from './media';
import lines from './lines.json';

type Options = {
  signal: AbortSignal;
  resume: boolean;
  history: string;
  known: string[];
  connected(): void;
  transcript(operator: boolean, text: string): void;
  fact(id: string): boolean;
  failed(message: string): void;
};

// Start from the Answer/Resume gesture so browsers can unlock the speaker.
export async function liveCaller(options: Options) {
  const { signal } = options;
  const context = new AudioContext();
  let mic: Awaited<ReturnType<typeof openMicrophone>> | undefined;
  let socket: WebSocket | undefined;
  let input: AudioWorkletNode | undefined;
  let output = audioFormat('pcm_16000');
  let playbackAt = 0;
  const sources = new Set<AudioBufferSourceNode>();
  const learned = new Set(options.known);
  let operatorSpoke = false;
  function silence() {
    for (const source of sources) {
      source.stop();
      source.disconnect();
    }
    sources.clear();
    playbackAt = 0;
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
  const learn = (id: string) => {
    if (!operatorSpoke || !['location', 'smoke', 'breathing'].includes(id))
      return false;
    if (!learned.has(id) && !options.fact(id)) return false;
    learned.add(id);
    return true;
  };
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
    const info = await (
      await demoRequest('caller-session', '{}', 'application/json', signal)
    ).json();
    signal.throwIfAborted();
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
            if (input || !mic) return;
            const meta = msg.conversation_initiation_metadata_event;
            const format = audioFormat(
              meta.user_input_audio_format ?? 'pcm_16000',
            );
            output = audioFormat(meta.agent_output_audio_format ?? 'pcm_16000');
            input = new AudioWorkletNode(context, 'voice-microphone', {
              channelCount: 1,
            });
            input.port.onmessage = ({
              data: frame,
            }: MessageEvent<Float32Array>) => {
              if (ws.bufferedAmount < 256000)
                send({
                  user_audio_chunk: encodeInput(
                    frame,
                    context.sampleRate,
                    format,
                  ),
                });
            };
            context
              .createMediaStreamSource(mic.stream)
              .connect(input)
              .connect(context.destination);
            clearTimeout(timeout);
            options.connected();
            break;
          }
          case 'audio': {
            const { samples, rate } = decodeOutput(
              msg.audio_event.audio_base_64,
              output,
            );
            if (!samples.length) break;
            const buffer = context.createBuffer(1, samples.length, rate);
            buffer.copyToChannel(samples, 0);
            const node = context.createBufferSource();
            node.buffer = buffer;
            node.connect(context.destination);
            sources.add(node);
            node.onended = () => {
              sources.delete(node);
              node.disconnect();
            };
            playbackAt = Math.max(context.currentTime + 0.015, playbackAt);
            node.start(playbackAt);
            playbackAt += buffer.duration;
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
