/**
 * ESM-compatible entry point for the Vite/browser example.
 * src/index.ts uses require() for lazy platform detection, which doesn't work
 * in native ESM. This shim imports directly via ESM and hard-wires the web engine.
 */
import { useState, useRef, useEffect, useCallback } from 'react';
import { WebHushEngine } from '../src/web/WebHushEngine';
import type { HushConfig, HushEngine, HushEvent } from '../src/types';

export * from '../src/types';
export { TextDenoiser } from '../src/core/TextDenoiser';
export { WebHushEngine };

export function createHush(): HushEngine {
  return new WebHushEngine();
}

export interface UseHushState {
  listening: boolean;
  transcript: string;
  interim: string;
  lastRemoved: string[];
  level: number;
  gated: boolean;
  error: string | null;
  start: (config?: HushConfig) => Promise<void>;
  stop: () => Promise<void>;
  reset: () => void;
}

export function useHush(defaultConfig?: HushConfig): UseHushState {
  const engineRef = useRef<HushEngine | null>(null);
  const [listening, setListening] = useState(false);
  const [transcript, setTranscript] = useState('');
  const [interim, setInterim] = useState('');
  const [lastRemoved, setLastRemoved] = useState<string[]>([]);
  const [level, setLevel] = useState(0);
  const [gated, setGated] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const engine = createHush();
    engineRef.current = engine;
    const off = engine.addListener((e: HushEvent) => {
      switch (e.type) {
        case 'result':
          if (e.result.removed.length) setLastRemoved(e.result.removed);
          if (e.result.isFinal) {
            setTranscript((t) => (t ? t + ' ' : '') + e.result.text);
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
