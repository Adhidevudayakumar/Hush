/**
 * Hush — noise-cancelled voice-to-text for React Native, Android, iOS and web.
 *
 * Two layers of cancellation:
 *   1. Acoustic — platform noise suppression + echo cancellation + noise gate
 *   2. Textual  — removes noise-hallucinated tokens, fillers, stutters and
 *                 low-confidence garbage from the transcript
 *
 * Usage:
 *   import { createHush } from 'hush';
 *   const hush = createHush();
 *   hush.addListener(e => { if (e.type === 'result') console.log(e.result.text); });
 *   await hush.start({ locale: 'en-US' });
 */
import type { HushEngine, HushConfig } from './types';
export * from './types';
export { TextDenoiser } from './core/TextDenoiser';
/**
 * Create the right engine for the current platform.
 * - React Native (Android/iOS) → native bridge engine
 * - Browser → Web Speech + Web Audio engine
 */
export declare function createHush(): HushEngine;
export interface UseHushState {
    listening: boolean;
    /** Accumulated final, denoised text */
    transcript: string;
    /** Current interim (not yet final) text */
    interim: string;
    /** Words the denoiser cancelled in the last segment */
    lastRemoved: string[];
    level: number;
    gated: boolean;
    error: string | null;
    start: (config?: HushConfig) => Promise<void>;
    stop: () => Promise<void>;
    reset: () => void;
}
export declare function useHush(defaultConfig?: HushConfig): UseHushState;
