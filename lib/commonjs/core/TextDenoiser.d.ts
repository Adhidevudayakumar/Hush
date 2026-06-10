/**
 * TextDenoiser — "noise cancellation" for the *text* that speech-to-text produces.
 *
 * Background noise makes STT engines hallucinate: stray short tokens, stutter
 * repeats, filler sounds transcribed as words, low-confidence garbage segments.
 * This class removes them deterministically, on-device, with zero network calls.
 */
import type { RawTranscriptSegment, TextDenoiseConfig, HushResult } from '../types';
export declare class TextDenoiser {
    private cfg;
    private fillers;
    constructor(config?: TextDenoiseConfig);
    /** Run the full pipeline on one STT segment */
    process(segment: RawTranscriptSegment): HushResult;
    private result;
}
