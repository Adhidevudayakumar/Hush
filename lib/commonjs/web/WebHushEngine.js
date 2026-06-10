"use strict";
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
Object.defineProperty(exports, "__esModule", { value: true });
exports.WebHushEngine = void 0;
const TextDenoiser_1 = require("../core/TextDenoiser");
const WebNoiseSuppressor_1 = require("./WebNoiseSuppressor");
function getSpeechRecognition() {
    const w = window;
    return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}
class WebHushEngine {
    constructor() {
        this.listeners = new Set();
        this.recognition = null;
        this.suppressed = null;
        this.denoiser = new TextDenoiser_1.TextDenoiser();
        this.listening = false;
        this.recentlyGated = false;
        this.gateGraceUntil = 0;
    }
    async start(config = {}) {
        if (this.listening)
            return;
        const SpeechRecognition = getSpeechRecognition();
        if (!SpeechRecognition) {
            this.emit({
                type: 'error',
                error: { code: 'not-supported', message: 'Web Speech API not available in this browser.' },
            });
            throw new Error('Web Speech API not supported');
        }
        this.denoiser = new TextDenoiser_1.TextDenoiser(config.text);
        // Acoustic layer — also doubles as the permission prompt
        try {
            this.suppressed = await (0, WebNoiseSuppressor_1.createSuppressedStream)(config.audio);
            this.suppressed.onLevel((rms, gated) => {
                this.emit({ type: 'audioLevel', rms, gated });
                if (gated) {
                    this.recentlyGated = true;
                    this.gateGraceUntil = Date.now() + 400;
                }
                else if (Date.now() > this.gateGraceUntil) {
                    this.recentlyGated = false;
                }
            });
        }
        catch (e) {
            const denied = e?.name === 'NotAllowedError';
            this.emit({
                type: 'error',
                error: {
                    code: denied ? 'permission-denied' : 'audio-capture',
                    message: e?.message ?? 'Microphone unavailable',
                },
            });
            throw e;
        }
        const rec = new SpeechRecognition();
        rec.lang = config.locale ?? navigator.language ?? 'en-US';
        rec.continuous = config.continuous ?? true;
        rec.interimResults = config.interimResults ?? true;
        rec.maxAlternatives = 1;
        rec.onresult = (event) => {
            for (let i = event.resultIndex; i < event.results.length; i++) {
                const res = event.results[i];
                const alt = res[0];
                const segment = {
                    text: alt.transcript ?? '',
                    confidence: typeof alt.confidence === 'number' && alt.confidence > 0 ? alt.confidence : undefined,
                    isFinal: res.isFinal,
                    timestampMs: Date.now(),
                };
                // Acoustic-driven cancellation: if the gate was closed when this text
                // arrived and confidence is weak, treat it as a noise hallucination.
                if (this.recentlyGated && (segment.confidence ?? 0) < 0.5 && !res.isFinal) {
                    continue;
                }
                const result = this.denoiser.process(segment);
                if (result.text.length > 0 || result.isFinal) {
                    this.emit({ type: 'result', result });
                }
            }
        };
        rec.onstart = () => {
            this.listening = true;
            this.emit({ type: 'start' });
        };
        rec.onend = () => {
            // Chrome auto-stops after silence; restart if continuous mode is on
            if (this.listening && (config.continuous ?? true)) {
                try {
                    rec.start();
                    return;
                }
                catch {
                    /* fall through to end */
                }
            }
            this.listening = false;
            this.emit({ type: 'end' });
        };
        rec.onerror = (event) => {
            const map = {
                'not-allowed': 'permission-denied',
                'no-speech': 'no-speech',
                network: 'network',
                aborted: 'aborted',
                'audio-capture': 'audio-capture',
            };
            this.emit({
                type: 'error',
                error: { code: map[event.error] ?? 'unknown', message: event.error ?? 'unknown' },
            });
        };
        this.recognition = rec;
        rec.start();
    }
    async stop() {
        this.listening = false;
        this.recognition?.stop();
        await this.suppressed?.destroy();
        this.suppressed = null;
    }
    async abort() {
        this.listening = false;
        this.recognition?.abort();
        await this.suppressed?.destroy();
        this.suppressed = null;
    }
    isListening() {
        return this.listening;
    }
    addListener(listener) {
        this.listeners.add(listener);
        return () => this.listeners.delete(listener);
    }
    async capabilities() {
        const supported = navigator.mediaDevices?.getSupportedConstraints?.() ?? {};
        return {
            speechToText: getSpeechRecognition() !== null,
            platformNoiseSuppression: !!supported.noiseSuppression,
            echoCancellation: !!supported.echoCancellation,
            confidenceScores: true,
            platform: 'web',
        };
    }
    emit(event) {
        this.listeners.forEach((l) => l(event));
    }
}
exports.WebHushEngine = WebHushEngine;
