import type { FactId } from '../../shared/types';

export type LiveConnectionStatus = 'idle' | 'connecting' | 'connected' | 'error';

export interface LiveCallCallbacks {
  onStatus: (status: LiveConnectionStatus, detail?: string) => void;
  onTranscript: (speaker: 'operator' | 'caller', text: string) => void;
  onFact: (incidentId: string, factId: FactId, summary: string) => void;
  onMicLevel: (level: number) => void;
  onCallerSpeaking: (speaking: boolean) => void;
}

function downsampleTo16kPcmBase64(input: Float32Array, inputRate: number): string {
  const targetRate = 16000;
  const ratio = inputRate / targetRate;
  const outputLength = Math.max(1, Math.round(input.length / ratio));
  const buffer = new ArrayBuffer(outputLength * 2);
  const view = new DataView(buffer);

  for (let i = 0; i < outputLength; i++) {
    const pos = i * ratio;
    const left = Math.floor(pos);
    const right = Math.min(left + 1, input.length - 1);
    const frac = pos - left;
    const sample = Math.max(-1, Math.min(1, input[left] + (input[right] - input[left]) * frac));
    view.setInt16(i * 2, sample < 0 ? sample * 0x8000 : sample * 0x7fff, true);
  }

  const bytes = new Uint8Array(buffer);
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

function decode24kPcmBase64(base64: string): Float32Array<ArrayBuffer> {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  const view = new DataView(bytes.buffer);
  const sampleCount = Math.floor(bytes.length / 2);
  const samples = new Float32Array(sampleCount);
  for (let i = 0; i < sampleCount; i++) {
    samples[i] = view.getInt16(i * 2, true) / 0x8000;
  }
  return samples;
}

export class GeminiLiveCallClient {
  private ws: WebSocket | null = null;
  private audioCtx: AudioContext | null = null;
  private mediaStream: MediaStream | null = null;
  private workletNode: AudioWorkletNode | null = null;
  private playbackSources = new Set<AudioBufferSourceNode>();
  private nextPlaybackTime = 0;
  private muted = false;
  private disposed = false;

  constructor(private readonly callbacks: LiveCallCallbacks) {}

  async start(incidentId: string, knownFacts: FactId[], resume: boolean): Promise<void> {
    this.stop();
    this.disposed = false;
    this.callbacks.onStatus('connecting');

    try {
      const audioCtx = new AudioContext();
      this.audioCtx = audioCtx;
      await audioCtx.resume();
      await audioCtx.audioWorklet.addModule('/pcm-capture-worklet.js');

      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          channelCount: 1,
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
      });

      if (this.disposed) {
        stream.getTracks().forEach((t) => t.stop());
        return;
      }

      this.mediaStream = stream;

      const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const wsUrl = `${protocol}//${window.location.host}/ws/live`;
      const ws = new WebSocket(wsUrl);
      this.ws = ws;

      ws.onopen = () => {
        if (this.disposed) {
          ws.close();
          return;
        }
        ws.send(
          JSON.stringify({
            type: 'start',
            incidentId,
            knownFacts,
            resume,
          }),
        );
      };

      ws.onmessage = (event) => {
        if (this.disposed) return;
        let msg: Record<string, unknown>;
        try {
          msg = JSON.parse(String(event.data)) as Record<string, unknown>;
        } catch {
          return;
        }

        switch (msg.type) {
          case 'status': {
            const st = String(msg.status);
            if (st === 'connected') {
              this.startMicCapture();
              this.callbacks.onStatus('connected', String(msg.model ?? 'gemini-3.8-live'));
            } else if (st === 'connecting') {
              this.callbacks.onStatus('connecting');
            } else if (st === 'disconnected') {
              this.callbacks.onStatus('idle');
            }
            break;
          }
          case 'audio': {
            if (typeof msg.data === 'string') {
              this.playAudioChunk(msg.data);
            }
            break;
          }
          case 'interrupted': {
            this.flushPlayback();
            break;
          }
          case 'transcript': {
            const speaker = msg.speaker === 'operator' ? 'operator' : 'caller';
            const text = String(msg.text ?? '').trim();
            if (text) {
              this.callbacks.onTranscript(speaker, text);
            }
            break;
          }
          case 'fact': {
            const fid = String(msg.factId ?? '') as FactId;
            const summary = String(msg.summary ?? '');
            const incId = String(msg.incidentId ?? incidentId);
            this.callbacks.onFact(incId, fid, summary);
            break;
          }
          case 'error': {
            this.callbacks.onStatus('error', String(msg.message ?? 'Live call error'));
            this.stop(true);
            break;
          }
        }
      };

      ws.onerror = () => {
        if (!this.disposed) {
          this.callbacks.onStatus('error', 'WebSocket connection failed. Check server status.');
        }
      };

      ws.onclose = () => {
        if (!this.disposed) {
          this.callbacks.onStatus('idle');
        }
      };
    } catch (err) {
      const message =
        err instanceof DOMException && err.name === 'NotAllowedError'
          ? 'Microphone permission denied. Allow microphone access or use Text Simulation.'
          : err instanceof Error
            ? err.message
            : 'Unable to initialize live audio.';
      this.callbacks.onStatus('error', message);
      this.stop(true);
    }
  }

  private startMicCapture() {
    if (!this.audioCtx || !this.mediaStream || this.workletNode) return;

    const source = this.audioCtx.createMediaStreamSource(this.mediaStream);
    const worklet = new AudioWorkletNode(this.audioCtx, 'pcm-capture-processor', {
      channelCount: 1,
    });
    this.workletNode = worklet;

    // Silent sink keeps AudioWorklet running without echoing user's own voice
    const muteGain = this.audioCtx.createGain();
    muteGain.gain.value = 0;

    worklet.port.onmessage = (event: MessageEvent<Float32Array>) => {
      if (this.disposed || !this.ws || this.ws.readyState !== WebSocket.OPEN) return;
      const samples = event.data;

      if (this.muted) {
        this.callbacks.onMicLevel(0);
        return;
      }

      // Compute RMS level for visual meter
      let sum = 0;
      for (let i = 0; i < samples.length; i++) {
        sum += samples[i] * samples[i];
      }
      const rms = Math.min(1, Math.sqrt(sum / samples.length) * 4.5);
      this.callbacks.onMicLevel(rms);

      if (this.ws.bufferedAmount < 262144) {
        const base64 = downsampleTo16kPcmBase64(samples, this.audioCtx!.sampleRate);
        this.ws.send(JSON.stringify({ type: 'audio', data: base64 }));
      }
    };

    source.connect(worklet);
    worklet.connect(muteGain);
    muteGain.connect(this.audioCtx.destination);
  }

  private playAudioChunk(base64: string) {
    if (!this.audioCtx) return;
    const samples = decode24kPcmBase64(base64);
    if (!samples.length) return;

    const buffer = this.audioCtx.createBuffer(1, samples.length, 24000);
    buffer.copyToChannel(samples, 0);

    const src = this.audioCtx.createBufferSource();
    src.buffer = buffer;
    src.connect(this.audioCtx.destination);

    this.playbackSources.add(src);
    this.callbacks.onCallerSpeaking(true);

    src.onended = () => {
      this.playbackSources.delete(src);
      src.disconnect();
      if (this.playbackSources.size === 0) {
        this.callbacks.onCallerSpeaking(false);
      }
    };

    const now = this.audioCtx.currentTime;
    this.nextPlaybackTime = Math.max(now + 0.02, this.nextPlaybackTime);
    src.start(this.nextPlaybackTime);
    this.nextPlaybackTime += buffer.duration;
  }

  private flushPlayback() {
    for (const src of this.playbackSources) {
      try {
        src.stop();
        src.disconnect();
      } catch {
        // Ignore already-stopped nodes
      }
    }
    this.playbackSources.clear();
    this.nextPlaybackTime = 0;
    this.callbacks.onCallerSpeaking(false);
  }

  setMuted(muted: boolean) {
    this.muted = muted;
    if (muted && this.ws?.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify({ type: 'audio_end' }));
      this.callbacks.onMicLevel(0);
    }
  }

  sendText(text: string) {
    if (this.ws?.readyState === WebSocket.OPEN && text.trim()) {
      this.ws.send(JSON.stringify({ type: 'text', text: text.trim() }));
    }
  }

  stop(keepErrorStatus = false) {
    this.disposed = true;
    this.flushPlayback();

    if (this.workletNode) {
      this.workletNode.port.close();
      this.workletNode.disconnect();
      this.workletNode = null;
    }

    if (this.mediaStream) {
      this.mediaStream.getTracks().forEach((t) => t.stop());
      this.mediaStream = null;
    }

    if (this.ws) {
      if (this.ws.readyState === WebSocket.OPEN) {
        this.ws.send(JSON.stringify({ type: 'stop' }));
      }
      if (this.ws.readyState < WebSocket.CLOSING) {
        this.ws.close();
      }
      this.ws = null;
    }

    if (this.audioCtx) {
      if (this.audioCtx.state !== 'closed') {
        void this.audioCtx.close().catch(() => {});
      }
      this.audioCtx = null;
    }

    this.callbacks.onMicLevel(0);
    this.callbacks.onCallerSpeaking(false);
    if (!keepErrorStatus) {
      this.callbacks.onStatus('idle');
    }
  }
}
