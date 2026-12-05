// The worklet batches 60ms microphone frames off the main thread for smooth low-latency WS streaming.
class VoiceMicrophoneProcessor extends AudioWorkletProcessor {
  frameSize = Math.round(sampleRate * 0.06);
  samples = new Float32Array(this.frameSize);
  used = 0;

  process(inputs) {
    const channel = inputs[0]?.[0];
    if (!channel) return true;
    for (const sample of channel) {
      this.samples[this.used++] = sample;
      if (this.used === this.samples.length) {
        this.port.postMessage(this.samples, [this.samples.buffer]);
        this.samples = new Float32Array(this.frameSize);
        this.used = 0;
      }
    }
    return true;
  }
}

registerProcessor('voice-microphone', VoiceMicrophoneProcessor);
