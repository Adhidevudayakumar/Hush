/**
 * WebHushEngine — full pipeline for browsers.
 *
 * mic → [browser DSP + high-pass + noise gate] → Web Speech API → TextDenoiser → events
 *
 * Note: the Web Speech API captures the microphone itself, so the audio chain's
 * job here is (a) permission warm-up with the right constraints, and (b) the
 * noise gate's level reports, which we use to *suppress STT results that arrive
 * while the gate says "this is noise, not speech"* — text-level cancellation
 * driven by the acoustic layer.
 */
import type { HushConfig, HushEngine, HushListener, HushCapabilities } from '../types';
export declare class WebHushEngine implements HushEngine {
    private listeners;
    private recognition;
    private suppressed;
    private denoiser;
    private listening;
    private recentlyGated;
    private gateGraceUntil;
    start(config?: HushConfig): Promise<void>;
    stop(): Promise<void>;
    abort(): Promise<void>;
    isListening(): boolean;
    addListener(listener: HushListener): () => void;
    capabilities(): Promise<HushCapabilities>;
    private emit;
}
