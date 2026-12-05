// ElevenLabs wire formats used by Caller Lab.
export function audioFormat(value: unknown) {
  const match = typeof value === 'string' ? /^(pcm|ulaw)_(\d+)$/.exec(value) : null;
  const rate = Number(match?.[2]);
  if (!match || rate < 8000 || rate > 96000) throw new Error('Use a PCM or μ-law audio format in the ElevenLabs agent.');
  return { ulaw: match[1] === 'ulaw', rate };
}

type AudioFormat = ReturnType<typeof audioFormat>;

function encodeUlaw(sample: number) {
  const sign = sample < 0 ? 0x80 : 0;
  const value = Math.min(32635, Math.round(Math.abs(sample) * 32767)) + 0x84;
  const exponent = Math.max(0, Math.floor(Math.log2(value)) - 7);
  return (~(sign | exponent << 4 | (value >> (exponent + 3)) & 0x0f)) & 0xff;
}

export function encodeInput(input: Float32Array, sourceRate: number, { ulaw, rate }: AudioFormat) {
  const ratio = sourceRate / rate;
  const length = Math.round(input.length / ratio);
  const bytes = new Uint8Array(length * (ulaw ? 1 : 2));
  const view = new DataView(bytes.buffer);
  for (let index = 0; index < length; index++) {
    const position = index * ratio;
    const left = Math.floor(position);
    const right = Math.min(left + 1, input.length - 1);
    const sample = Math.max(-1, Math.min(1, input[left] + (input[right] - input[left]) * (position - left)));
    if (ulaw) bytes[index] = encodeUlaw(sample);
    else view.setInt16(index * 2, sample < 0 ? sample * 32768 : sample * 32767, true);
  }
  return btoa(String.fromCharCode(...bytes));
}

export function decodeOutput(base64: string, { ulaw, rate }: AudioFormat) {
  const bytes = Uint8Array.from(atob(base64), value => value.charCodeAt(0));
  const samples = new Float32Array(Math.floor(bytes.length / (ulaw ? 1 : 2)));
  const view = new DataView(bytes.buffer);
  for (let index = 0; index < samples.length; index++) {
    if (ulaw) {
      const value = (~bytes[index]) & 0xff;
      const magnitude = ((((value & 0x0f) << 3) + 0x84) << ((value >> 4) & 7)) - 0x84;
      samples[index] = (value & 0x80 ? -magnitude : magnitude) / 32768;
    } else {
      samples[index] = view.getInt16(index * 2, true) / 32768;
    }
  }
  return { samples, rate };
}
