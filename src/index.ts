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

function isReactNative(): boolean {
  return (
    typeof navigator !== 'undefined' && (navigator as any).product === 'ReactNative'
  );
}

function isWeb(): boolean {
  return typeof window !== 'undefined' && typeof (window as any).document !== 'undefined';
}

/**
 * Create the right engine for the current platform.
 * - React Native (Android/iOS) → native bridge engine
 * - Browser → Web Speech + Web Audio engine
 */
export function createHush(): HushEngine {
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

/* ------------------------------------------------------------------ */
/* Optional React hook (works in React DOM and React Native)           */
/* ------------------------------------------------------------------ */

let React: any = null;
try {
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  React = require('react');
} catch {
  /* react not installed — hook unavailable, core API still works */
}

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

export function useHush(defaultConfig?: HushConfig): UseHushState {
  if (!React) throw new Error('useHush requires react to be installed.');
  const { useState, useRef, useEffect, useCallback } = React;

  const engineRef = useRef(null as HushEngine | null);
  const [listening, setListening] = useState(false);
  const [transcript, setTranscript] = useState('');
  const [interim, setInterim] = useState('');
  const [lastRemoved, setLastRemoved] = useState([] as string[]);
  const [level, setLevel] = useState(0);
  const [gated, setGated] = useState(false);
  const [error, setError] = useState(null as string | null);

  useEffect(() => {
    const engine = createHush();
    engineRef.current = engine;
    const off = engine.addListener((e) => {
      switch (e.type) {
        case 'result':
          if (e.result.removed.length) setLastRemoved(e.result.removed);
          if (e.result.isFinal) {
            setTranscript((t: string) => (t ? t + ' ' : '') + e.result.text);
            setInterim('');
          } else {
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
      engine.abort().catch(() => {});
    };
  }, []);

  const start = useCallback(
    (config?: HushConfig) => engineRef.current!.start({ ...defaultConfig, ...config }),
    [defaultConfig],
  );
  const stop = useCallback(() => engineRef.current!.stop(), []);
  const reset = useCallback(() => {
    setTranscript('');
    setInterim('');
    setLastRemoved([]);
  }, []);

  return { listening, transcript, interim, lastRemoved, level, gated, error, start, stop, reset };
}
