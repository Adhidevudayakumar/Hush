/**
 * Hush — shared types
 */
export interface HushConfig {
    /** Language for speech recognition, BCP-47 (e.g. "en-US", "ml-IN", "hi-IN") */
    locale?: string;
    /** Emit partial (interim) results while the user is still speaking */
    interimResults?: boolean;
    /** Keep listening until stop() is called */
    continuous?: boolean;
    /** Acoustic noise-suppression options */
    audio?: AudioDenoiseConfig;
    /** Text-level denoising options */
    text?: TextDenoiseConfig;
}
export interface AudioDenoiseConfig {
    /** Use platform noise suppression (NoiseSuppressor / voice processing / noiseSuppression constraint). Default: true */
    noiseSuppression?: boolean;
    /** Echo cancellation. Default: true */
    echoCancellation?: boolean;
    /** Automatic gain control. Default: true */
    autoGainControl?: boolean;
    /** Web only: high-pass cutoff in Hz to kill rumble/hum (0 disables). Default: 90 */
    highPassHz?: number;
    /** Web only: noise gate threshold in dBFS (signal below this is muted). Default: -50 */
    gateThresholdDb?: number;
}
export interface TextDenoiseConfig {
    /** Drop words/segments whose STT confidence is below this (0–1). Default: 0.35 */
    minConfidence?: number;
    /** Strip filler words ("um", "uh", "like", …). Default: true */
    removeFillers?: boolean;
    /** Extra filler words to strip, in addition to the built-in list */
    customFillers?: string[];
    /** Collapse stutter repetitions ("the the the" → "the"). Default: true */
    collapseRepeats?: boolean;
    /** Drop junk tokens STT hallucinates from noise (lone consonant clusters, etc.). Default: true */
    dropJunkTokens?: boolean;
    /** Drop entire segments shorter than this many words when confidence is also low. Default: 1 */
    minSegmentWords?: number;
    /** Normalise whitespace and capitalise sentence starts. Default: true */
    tidy?: boolean;
}
/** A recognised chunk, before text denoising */
export interface RawTranscriptSegment {
    text: string;
    /** 0–1 if the engine reports it; undefined otherwise */
    confidence?: number;
    isFinal: boolean;
    timestampMs: number;
}
/** What Hush emits after both layers of cancellation */
export interface HushResult {
    /** Cleaned text */
    text: string;
    /** What the engine originally returned */
    rawText: string;
    /** Words removed by the text denoiser */
    removed: string[];
    confidence?: number;
    isFinal: boolean;
    timestampMs: number;
}
export type HushEvent = {
    type: 'result';
    result: HushResult;
} | {
    type: 'audioLevel';
    rms: number;
    gated: boolean;
} | {
    type: 'start';
} | {
    type: 'end';
} | {
    type: 'error';
    error: HushError;
};
export interface HushError {
    code: 'permission-denied' | 'not-supported' | 'no-speech' | 'network' | 'aborted' | 'audio-capture' | 'unknown';
    message: string;
}
export type HushListener = (event: HushEvent) => void;
export interface HushEngine {
    start(config?: HushConfig): Promise<void>;
    stop(): Promise<void>;
    abort(): Promise<void>;
    isListening(): boolean;
    addListener(listener: HushListener): () => void;
    /** Platform capability report — what's actually feasible on this device */
    capabilities(): Promise<HushCapabilities>;
}
export interface HushCapabilities {
    speechToText: boolean;
    platformNoiseSuppression: boolean;
    echoCancellation: boolean;
    confidenceScores: boolean;
    platform: 'web' | 'android' | 'ios' | 'unknown';
}
