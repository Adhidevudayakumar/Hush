"use strict";
/**
 * TextDenoiser — "noise cancellation" for the *text* that speech-to-text produces.
 *
 * Background noise makes STT engines hallucinate: stray short tokens, stutter
 * repeats, filler sounds transcribed as words, low-confidence garbage segments.
 * This class removes them deterministically, on-device, with zero network calls.
 */
Object.defineProperty(exports, "__esModule", { value: true });
exports.TextDenoiser = void 0;
const DEFAULT_FILLERS = new Set([
    'um', 'umm', 'uh', 'uhh', 'er', 'err', 'ah', 'ahh', 'hmm', 'hm', 'mm',
    'mhm', 'uhm', 'erm', 'huh', 'eh',
    // common STT noise hallucinations
    'sss', 'shh', 'shhh', 'psst', 'tsk',
]);
/** Tokens with no vowels and 3+ chars are almost always noise artifacts ("krpt", "fff") */
const JUNK_RE = /^[^aeiouAEIOU\u0900-\u0DFF]{3,}$/;
/** Strip leading/trailing punctuation for comparisons */
const EDGE_PUNCT_RE = /^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu;
class TextDenoiser {
    constructor(config = {}) {
        this.cfg = {
            minConfidence: config.minConfidence ?? 0.35,
            removeFillers: config.removeFillers ?? true,
            customFillers: config.customFillers ?? [],
            collapseRepeats: config.collapseRepeats ?? true,
            dropJunkTokens: config.dropJunkTokens ?? true,
            minSegmentWords: config.minSegmentWords ?? 1,
            tidy: config.tidy ?? true,
        };
        this.fillers = new Set([
            ...DEFAULT_FILLERS,
            ...this.cfg.customFillers.map((w) => w.toLowerCase()),
        ]);
    }
    /** Run the full pipeline on one STT segment */
    process(segment) {
        const removed = [];
        let text = segment.text;
        // 1. Segment-level confidence gate: a tiny, low-confidence segment is
        //    almost certainly noise the engine "heard" as speech — cancel it whole.
        const words = text.trim().split(/\s+/).filter(Boolean);
        const conf = segment.confidence;
        if (conf !== undefined &&
            conf < this.cfg.minConfidence &&
            words.length <= Math.max(this.cfg.minSegmentWords, 2)) {
            removed.push(...words);
            return this.result('', segment, removed);
        }
        // 2. Token-level filtering
        let tokens = words;
        if (this.cfg.removeFillers) {
            tokens = tokens.filter((t) => {
                const bare = t.replace(EDGE_PUNCT_RE, '').toLowerCase();
                if (this.fillers.has(bare)) {
                    removed.push(t);
                    return false;
                }
                return true;
            });
        }
        if (this.cfg.dropJunkTokens) {
            tokens = tokens.filter((t) => {
                const bare = t.replace(EDGE_PUNCT_RE, '');
                if (bare.length >= 3 && JUNK_RE.test(bare)) {
                    removed.push(t);
                    return false;
                }
                return true;
            });
        }
        if (this.cfg.collapseRepeats) {
            const collapsed = [];
            for (const t of tokens) {
                const prev = collapsed[collapsed.length - 1];
                if (prev !== undefined &&
                    prev.replace(EDGE_PUNCT_RE, '').toLowerCase() ===
                        t.replace(EDGE_PUNCT_RE, '').toLowerCase()) {
                    removed.push(t);
                    continue;
                }
                collapsed.push(t);
            }
            tokens = collapsed;
        }
        text = tokens.join(' ');
        // 3. Tidy
        if (this.cfg.tidy) {
            text = text
                .replace(/\s+([,.;:!?])/g, '$1') // no space before punctuation
                .replace(/\s{2,}/g, ' ')
                .trim();
            if (text.length > 0) {
                text = text[0].toUpperCase() + text.slice(1);
            }
        }
        return this.result(text, segment, removed);
    }
    result(text, seg, removed) {
        return {
            text,
            rawText: seg.text,
            removed,
            confidence: seg.confidence,
            isFinal: seg.isFinal,
            timestampMs: seg.timestampMs,
        };
    }
}
exports.TextDenoiser = TextDenoiser;
