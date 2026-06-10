/**
 * NativeHushEngine — React Native bridge to the Android/iOS modules.
 *
 * The native side handles acoustic suppression + STT; transcripts come back
 * over the event emitter and pass through the same TextDenoiser used on web,
 * so text-level cancellation behaves identically across platforms.
 */

import { NativeModules, NativeEventEmitter, Platform } from 'react-native';
import type {
  HushConfig,
  HushEngine,
  HushListener,
  HushEvent,
  HushCapabilities,
  RawTranscriptSegment,
} from '../types';
import { TextDenoiser } from '../core/TextDenoiser';

const LINKING_ERROR =
  `The package 'hush' doesn't seem to be linked. Make sure:\n` +
  Platform.select({ ios: "- You have run 'pod install'\n", default: '' }) +
  '- You rebuilt the app after installing the package\n';

const HushNative = NativeModules.Hush
  ? NativeModules.Hush
  : new Proxy(
      {},
      {
        get() {
          throw new Error(LINKING_ERROR);
        },
      },
    );

export class NativeHushEngine implements HushEngine {
  private listeners = new Set<HushListener>();
  private denoiser = new TextDenoiser();
  private listening = false;
  private subscriptions: { remove: () => void }[] = [];
  private emitter = new NativeEventEmitter(NativeModules.Hush);

  async start(config: HushConfig = {}): Promise<void> {
    if (this.listening) return;
    this.denoiser = new TextDenoiser(config.text);

    this.subscriptions = [
      this.emitter.addListener('hushResult', (e: any) => {
        const segment: RawTranscriptSegment = {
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
      this.emitter.addListener('hushAudioLevel', (e: any) => {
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
      this.emitter.addListener('hushError', (e: any) => {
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

  async stop(): Promise<void> {
    this.listening = false;
    await HushNative.stop();
    this.teardown();
  }

  async abort(): Promise<void> {
    this.listening = false;
    await HushNative.abort();
    this.teardown();
  }

  isListening(): boolean {
    return this.listening;
  }

  addListener(listener: HushListener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  async capabilities(): Promise<HushCapabilities> {
    const caps = await HushNative.capabilities();
    return {
      speechToText: !!caps.speechToText,
      platformNoiseSuppression: !!caps.platformNoiseSuppression,
      echoCancellation: !!caps.echoCancellation,
      confidenceScores: !!caps.confidenceScores,
      platform: Platform.OS === 'ios' ? 'ios' : 'android',
    };
  }

  private teardown() {
    this.subscriptions.forEach((s) => s.remove());
    this.subscriptions = [];
  }

  private emit(event: HushEvent) {
    this.listeners.forEach((l) => l(event));
  }
}
