/**
 * NativeHushEngine — React Native bridge to the Android/iOS modules.
 *
 * The native side handles acoustic suppression + STT; transcripts come back
 * over the event emitter and pass through the same TextDenoiser used on web,
 * so text-level cancellation behaves identically across platforms.
 */
import type { HushConfig, HushEngine, HushListener, HushCapabilities } from '../types';
export declare class NativeHushEngine implements HushEngine {
    private listeners;
    private denoiser;
    private listening;
    private subscriptions;
    private emitter;
    start(config?: HushConfig): Promise<void>;
    stop(): Promise<void>;
    abort(): Promise<void>;
    isListening(): boolean;
    addListener(listener: HushListener): () => void;
    capabilities(): Promise<HushCapabilities>;
    private teardown;
    private emit;
}
