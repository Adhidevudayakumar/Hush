"use strict";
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
var __createBinding = (this && this.__createBinding) || (Object.create ? (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    var desc = Object.getOwnPropertyDescriptor(m, k);
    if (!desc || ("get" in desc ? !m.__esModule : desc.writable || desc.configurable)) {
      desc = { enumerable: true, get: function() { return m[k]; } };
    }
    Object.defineProperty(o, k2, desc);
}) : (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    o[k2] = m[k];
}));
var __exportStar = (this && this.__exportStar) || function(m, exports) {
    for (var p in m) if (p !== "default" && !Object.prototype.hasOwnProperty.call(exports, p)) __createBinding(exports, m, p);
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.useHush = exports.createHush = exports.TextDenoiser = void 0;
__exportStar(require("./types"), exports);
var TextDenoiser_1 = require("./core/TextDenoiser");
Object.defineProperty(exports, "TextDenoiser", { enumerable: true, get: function () { return TextDenoiser_1.TextDenoiser; } });
function isReactNative() {
    return (typeof navigator !== 'undefined' && navigator.product === 'ReactNative');
}
function isWeb() {
    return typeof window !== 'undefined' && typeof window.document !== 'undefined';
}
/**
 * Create the right engine for the current platform.
 * - React Native (Android/iOS) → native bridge engine
 * - Browser → Web Speech + Web Audio engine
 */
function createHush() {
    if (isReactNative()) {
        const { NativeHushEngine } = require('./native/NativeHushEngine');
        return new NativeHushEngine();
    }
    if (isWeb()) {
        const { WebHushEngine } = require('./web/WebHushEngine');
        return new WebHushEngine();
    }
    throw new Error('hush: unsupported platform (need React Native or a browser).');
}
exports.createHush = createHush;
/* ------------------------------------------------------------------ */
/* Optional React hook (works in React DOM and React Native)           */
/* ------------------------------------------------------------------ */
let React = null;
try {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    React = require('react');
}
catch {
    /* react not installed — hook unavailable, core API still works */
}
function useHush(defaultConfig) {
    if (!React)
        throw new Error('useHush requires react to be installed.');
    const { useState, useRef, useEffect, useCallback } = React;
    const engineRef = useRef(null);
    const [listening, setListening] = useState(false);
    const [transcript, setTranscript] = useState('');
    const [interim, setInterim] = useState('');
    const [lastRemoved, setLastRemoved] = useState([]);
    const [level, setLevel] = useState(0);
    const [gated, setGated] = useState(false);
    const [error, setError] = useState(null);
    useEffect(() => {
        const engine = createHush();
        engineRef.current = engine;
        const off = engine.addListener((e) => {
            switch (e.type) {
                case 'result':
                    if (e.result.removed.length)
                        setLastRemoved(e.result.removed);
                    if (e.result.isFinal) {
                        setTranscript((t) => (t ? t + ' ' : '') + e.result.text);
                        setInterim('');
                    }
                    else {
                        setInterim(e.result.text);
                    }
                    break;
                case 'audioLevel':
                    setLevel(e.rms);
                    setGated(e.gated);
                    break;
                case 'start':
                    setListening(true);
                    setError(null);
                    break;
                case 'end':
                    setListening(false);
                    break;
                case 'error':
                    setError(e.error.message);
                    break;
            }
        });
        return () => {
            off();
            engine.abort().catch(() => { });
        };
    }, []);
    const start = useCallback((config) => engineRef.current.start({ ...defaultConfig, ...config }), [defaultConfig]);
    const stop = useCallback(() => engineRef.current.stop(), []);
    const reset = useCallback(() => {
        setTranscript('');
        setInterim('');
        setLastRemoved([]);
    }, []);
    return { listening, transcript, interim, lastRemoved, level, gated, error, start, stop, reset };
}
exports.useHush = useHush;
