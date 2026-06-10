"use strict";
/**
 * NativeHushEngine — React Native bridge to the Android/iOS modules.
 *
 * The native side handles acoustic suppression + STT; transcripts come back
 * over the event emitter and pass through the same TextDenoiser used on web,
 * so text-level cancellation behaves identically across platforms.
 */
Object.defineProperty(exports, "__esModule", { value: true });
exports.NativeHushEngine = void 0;
const react_native_1 = require("react-native");
const TextDenoiser_1 = require("../core/TextDenoiser");
const LINKING_ERROR = `The package 'hush' doesn't seem to be linked. Make sure:\n` +
    react_native_1.Platform.select({ ios: "- You have run 'pod install'\n", default: '' }) +
    '- You rebuilt the app after installing the package\n';
const HushNative = react_native_1.NativeModules.Hush
    ? react_native_1.NativeModules.Hush
    : new Proxy({}, {
        get() {
            throw new Error(LINKING_ERROR);
        },
    });
class NativeHushEngine {
    constructor() {
        this.listeners = new Set();
        this.denoiser = new TextDenoiser_1.TextDenoiser();
        this.listening = false;
        this.subscriptions = [];
        this.emitter = new react_native_1.NativeEventEmitter(react_native_1.NativeModules.Hush);
    }
    async start(config = {}) {
        if (this.listening)
            return;
        this.denoiser = new TextDenoiser_1.TextDenoiser(config.text);
        this.subscriptions = [
            this.emitter.addListener('hushResult', (e) => {
                const segment = {
                    text: e.text ?? '',
                    confidence: typeof e.confidence === 'number' && e.confidence >= 0 ? e.confidence : undefined,
                    isFinal: !!e.isFinal,
                    timestampMs: Date.now(),
                };
                const result = this.denoiser.process(segment);
                if (result.text.length > 0 || result.isFinal) {
                    this.emit({ type: 'result', result });
                }
            }),
            this.emitter.addListener('hushAudioLevel', (e) => {
                this.emit({ type: 'audioLevel', rms: e.rms ?? 0, gated: !!e.gated });
            }),
            this.emitter.addListener('hushStart', () => {
                this.listening = true;
                this.emit({ type: 'start' });
            }),
            this.emitter.addListener('hushEnd', () => {
                this.listening = false;
                this.emit({ type: 'end' });
            }),
            this.emitter.addListener('hushError', (e) => {
                this.emit({
                    type: 'error',
                    error: { code: e.code ?? 'unknown', message: e.message ?? 'Unknown native error' },
                });
            }),
        ];
        await HushNative.start({
            locale: config.locale ?? 'en-US',
            interimResults: config.interimResults ?? true,
            continuous: config.continuous ?? true,
            noiseSuppression: config.audio?.noiseSuppression ?? true,
            echoCancellation: config.audio?.echoCancellation ?? true,
            autoGainControl: config.audio?.autoGainControl ?? true,
        });
    }
    async stop() {
        this.listening = false;
        await HushNative.stop();
        this.teardown();
    }
    async abort() {
        this.listening = false;
        await HushNative.abort();
        this.teardown();
    }
    isListening() {
        return this.listening;
    }
    addListener(listener) {
        this.listeners.add(listener);
        return () => this.listeners.delete(listener);
    }
    async capabilities() {
        const caps = await HushNative.capabilities();
        return {
            speechToText: !!caps.speechToText,
            platformNoiseSuppression: !!caps.platformNoiseSuppression,
            echoCancellation: !!caps.echoCancellation,
            confidenceScores: !!caps.confidenceScores,
            platform: react_native_1.Platform.OS === 'ios' ? 'ios' : 'android',
        };
    }
    teardown() {
        this.subscriptions.forEach((s) => s.remove());
        this.subscriptions = [];
    }
    emit(event) {
        this.listeners.forEach((l) => l(event));
    }
}
exports.NativeHushEngine = NativeHushEngine;
