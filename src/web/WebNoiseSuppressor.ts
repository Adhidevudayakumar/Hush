/**
 * WebNoiseSuppressor — acoustic layer for the web.
 *
 * Three-stage chain:
 *   1. Browser-native constraints: noiseSuppression / echoCancellation / autoGainControl
 *      (these run the browser's built-in DSP — same tech used in video calls)
 *   2. High-pass biquad filter — removes AC hum, fan rumble, handling noise (< ~90 Hz)
 *   3. Noise gate (AudioWorklet) — mutes the stream entirely when RMS is below
 *      the threshold, so silence stays silent and STT gets nothing to hallucinate on.
 *
 * Output is a MediaStream you can pipe anywhere (STT, MediaRecorder, WebRTC).
 */

import type { AudioDenoiseConfig } from '../types';

const GATE_WORKLET = `
class HushGate extends AudioWorkletProcessor {
  constructor(options) {
    super();
    this.thresholdDb = options.processorOptions.thresholdDb ?? -50;
    this.attack = 0.9;   // smoothing when opening
    this.release = 0.995; // smoothing when closing (slower, avoids choppiness)
    this.env = 0;
    this.frame = 0;
  }
  process(inputs, outputs) {
    const input = inputs[0];
    const output = outputs[0];
    if (!input || input.length === 0) return true;
    const threshold = Math.pow(10, this.thresholdDb / 20);
    for (let ch = 0; ch < input.length; ch++) {
      const inp = input[ch];
      const out = output[ch];
      for (let i = 0; i < inp.length; i++) {
        const a = Math.abs(inp[i]);
        const coeff = a > this.env ? this.attack : this.release;
        this.env = coeff * this.env + (1 - coeff) * a;
        out[i] = this.env > threshold ? inp[i] : 0;
      }
    }
    // report level ~10x/sec for UI meters
    if ((this.frame++ & 511) === 0) {
      this.port.postMessage({ rms: this.env, gated: this.env <= threshold });
    }
    return true;
  }
}
registerProcessor('hush-gate', HushGate);
`;

export interface SuppressedStream {
  /** The denoised stream — feed this to STT / MediaRecorder */
  stream: MediaStream;
  /** Raw mic stream (kept so we can stop tracks) */
  rawStream: MediaStream;
  /** Live level reports from the gate */
  onLevel: (cb: (rms: number, gated: boolean) => void) => void;
  /** Tear everything down */
  destroy: () => Promise<void>;
}

export async function createSuppressedStream(
  config: AudioDenoiseConfig = {},
): Promise<SuppressedStream> {
  const {
    noiseSuppression = true,
    echoCancellation = true,
    autoGainControl = true,
    highPassHz = 90,
    gateThresholdDb = -50,
  } = config;

  // Stage 1 — browser DSP
  const rawStream = await navigator.mediaDevices.getUserMedia({
    audio: { noiseSuppression, echoCancellation, autoGainControl },
  });

  const ctx = new AudioContext();
  const source = ctx.createMediaStreamSource(rawStream);
  let node: AudioNode = source;

  // Stage 2 — high-pass
  if (highPassHz > 0) {
    const hp = ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = highPassHz;
    hp.Q.value = 0.707;
    node.connect(hp);
    node = hp;
  }

  // Stage 3 — noise gate worklet
  let levelCb: ((rms: number, gated: boolean) => void) | null = null;
  try {
    const blob = new Blob([GATE_WORKLET], { type: 'application/javascript' });
    const url = URL.createObjectURL(blob);
    await ctx.audioWorklet.addModule(url);
    URL.revokeObjectURL(url);

    const gate = new AudioWorkletNode(ctx, 'hush-gate', {
      processorOptions: { thresholdDb: gateThresholdDb },
    });
    gate.port.onmessage = (e) => levelCb?.(e.data.rms, e.data.gated);
    node.connect(gate);
    node = gate;
  } catch {
    // AudioWorklet unavailable (very old browser) — chain still works without the gate
  }

  const dest = ctx.createMediaStreamDestination();
  node.connect(dest);

  return {
    stream: dest.stream,
    rawStream,
    onLevel: (cb) => {
      levelCb = cb;
    },
    destroy: async () => {
      rawStream.getTracks().forEach((t) => t.stop());
      dest.stream.getTracks().forEach((t) => t.stop());
      await ctx.close();
    },
  };
}
