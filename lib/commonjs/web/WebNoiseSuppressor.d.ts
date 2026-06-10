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
export declare function createSuppressedStream(config?: AudioDenoiseConfig): Promise<SuppressedStream>;
