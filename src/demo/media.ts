import { openMicrophone } from '../audio/microphone';
import type { Line } from './case';
import lines from './lines.json';

export async function demoRequest(
  path: string,
  body: BodyInit,
  type: string,
  signal: AbortSignal,
) {
  const response = await fetch('/api/voice/demo/' + path, {
    method: 'POST',
    headers: { 'Content-Type': type },
    body,
    signal: AbortSignal.any([signal, AbortSignal.timeout(24000)]),
  });
  if (!response.ok)
    throw new Error('Live service unavailable. Retry or choose dialogue options.');
  return response;
}

export async function recordTurn(
  signal: AbortSignal,
  ready: (stop: () => void) => void,
): Promise<Blob> {
  if (!window.MediaRecorder)
    throw new Error('Recording unavailable. Choose dialogue options to continue.');
  const mic = await openMicrophone();
  try {
    signal.throwIfAborted();
    const mimeType = ['audio/webm', 'audio/mp4', 'audio/ogg'].find((type) =>
      MediaRecorder.isTypeSupported(type),
    );
    if (!mimeType)
      throw new Error('Recording format unavailable. Choose dialogue options to continue.');
    const recorder = new MediaRecorder(mic.stream, { mimeType });
    return await new Promise<Blob>((resolve, reject) => {
      const chunks: Blob[] = [];
      const stop = () => {
        if (recorder.state !== 'inactive') recorder.stop();
      };
      const timer = window.setTimeout(stop, 18000);
      function cleanup() {
        clearTimeout(timer);
        signal.removeEventListener('abort', cancel);
      }
      function cancel() {
        stop();
        cleanup();
        reject(signal.reason);
      }
      recorder.ondataavailable = (e) => chunks.push(e.data);
      recorder.onstop = () => {
        cleanup();
        resolve(new Blob(chunks, { type: mimeType }));
      };
      recorder.onerror = () => {
        cleanup();
        reject(new Error('Recording failed. Choose dialogue options to continue.'));
      };
      signal.addEventListener('abort', cancel, { once: true });
      try {
        recorder.start();
        ready(stop);
      } catch (err) {
        cleanup();
        reject(err);
      }
    });
  } finally {
    mic.close();
  }
}

function speakFallback(text: string, signal: AbortSignal) {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
  const synth = window.speechSynthesis;
  const utterance = new SpeechSynthesisUtterance(text);
  utterance.lang = 'en-SG';
  const cancel = () => synth.cancel();
  signal.addEventListener('abort', cancel, { once: true });
  utterance.onend = () => signal.removeEventListener('abort', cancel);
  utterance.onerror = () => signal.removeEventListener('abort', cancel);
  synth.cancel();
  synth.speak(utterance);
}

export async function playLine(line: Line, signal: AbortSignal) {
  const response = await demoRequest(
    'clip',
    JSON.stringify({ line }),
    'application/json',
    signal,
  );
  if (response.status === 204) {
    signal.throwIfAborted();
    speakFallback(lines[line][1], signal);
    return;
  }
  const blob = await response.blob();
  signal.throwIfAborted();
  const url = URL.createObjectURL(blob);
  const audio = new Audio(url);
  function cleanup() {
    audio.pause();
    URL.revokeObjectURL(url);
    signal.removeEventListener('abort', cleanup);
  }
  signal.addEventListener('abort', cleanup, { once: true });
  audio.onended = cleanup;
  audio.onerror = cleanup;
  try {
    await audio.play();
  } catch (err) {
    cleanup();
    throw err;
  }
}
