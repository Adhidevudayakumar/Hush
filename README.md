# Hush 🤫

**Noise-cancelled voice-to-text for React Native, Android, iOS and web.**

Hush sits on top of each platform's native speech-to-text engine and cancels noise in **two layers**:

1. **Acoustic layer** — suppresses background noise *before* the audio reaches the speech engine
2. **Text layer** — cancels the garbage text that noise causes the speech engine to generate (hallucinated tokens, fillers, stutters, low-confidence segments)

```
mic ──► [noise suppression + echo cancel + noise gate] ──► native STT ──► [text denoiser] ──► clean text
        └────────────── acoustic cancellation ─────────┘                 └─ text cancellation ─┘
```

## Technical feasibility

| Capability | Web | Android | iOS |
|---|---|---|---|
| Noise suppression | `noiseSuppression` constraint + Web Audio high-pass + AudioWorklet noise gate | `android.media.audiofx.NoiseSuppressor` (hardware-backed on most devices) | `AVAudioEngine.setVoiceProcessingEnabled(true)` — Apple's FaceTime DSP |
| Echo cancellation | `echoCancellation` constraint | `AcousticEchoCanceler` | included in voice processing |
| Speech-to-text | Web Speech API | `android.speech.SpeechRecognizer` | `SFSpeechRecognizer` |
| Confidence scores | ✅ per alternative | ✅ `CONFIDENCE_SCORES` | ✅ per segment |
| Fully on-device option | ❌ (Chrome routes to server) | ✅ (device-dependent) | ✅ (iOS 13+) |
| Custom DSP injection into STT input | ❌ Web Speech captures its own mic | ⚠️ effects attach to the session, not the buffer path | ✅ STT is fed the *processed* buffers |

**Verdict: feasible on all four targets**, with one honest caveat: on **web**, the Web Speech API opens its own microphone capture, so Hush can't inject the gated stream directly into it. Instead Hush runs the gate in parallel and uses its signal to **discard STT results that arrive while the gate reports noise** — cancellation moves from the audio domain to the text domain, which is exactly what the text layer is for. On **iOS** the pipeline is fully serial: the recognizer only ever sees denoised, gate-passed audio.

## Install

```sh
npm install hush
# iOS
cd ios && pod install
```

**Android** — autolinking handles registration. `RECORD_AUDIO` permission is declared by the library; request it at runtime before calling `start()`.

**iOS** — add to `Info.plist`:
```xml
<key>NSMicrophoneUsageDescription</key>
<string>Voice input</string>
<key>NSSpeechRecognitionUsageDescription</key>
<string>Transcribe your speech</string>
```

**Web** — no setup. HTTPS (or localhost) required for microphone access.

## Usage

### React hook (RN + web)

```tsx
import { useHush } from 'hush';

function VoiceInput() {
  const { listening, transcript, interim, lastRemoved, gated, start, stop } = useHush({
    locale: 'en-US',
    text: { minConfidence: 0.4, customFillers: ['basically'] },
  });

  return (
    <>
      <Button title={listening ? 'Stop' : 'Speak'} onPress={listening ? stop : () => start()} />
      <Text>{transcript} {interim}</Text>
      {lastRemoved.length > 0 && <Text>Cancelled: {lastRemoved.join(', ')}</Text>}
    </>
  );
}
```

### Imperative API

```ts
import { createHush } from 'hush';

const hush = createHush(); // auto-detects platform

hush.addListener((e) => {
  switch (e.type) {
    case 'result':
      console.log('clean:', e.result.text);
      console.log('raw:  ', e.result.rawText);
      console.log('cancelled:', e.result.removed);
      break;
    case 'audioLevel':
      updateMeter(e.rms, e.gated);
      break;
    case 'error':
      console.warn(e.error.code, e.error.message);
  }
});

await hush.start({
  locale: 'en-US',
  continuous: true,
  interimResults: true,
  audio: { noiseSuppression: true, highPassHz: 90, gateThresholdDb: -50 },
  text: { minConfidence: 0.35, removeFillers: true, collapseRepeats: true },
});

// later
await hush.stop();
```

### Text denoiser standalone

Already have transcripts from another STT engine? Use the text layer alone:

```ts
import { TextDenoiser } from 'hush';

const denoiser = new TextDenoiser({ minConfidence: 0.4 });
const out = denoiser.process({
  text: 'um so the the krrp report is uh ready',
  confidence: 0.82,
  isFinal: true,
  timestampMs: Date.now(),
});
// out.text     → "So the report is ready"
// out.removed  → ["um", "the", "krrp", "uh"]
```

## What the text layer cancels

| Artifact | Cause | Strategy |
|---|---|---|
| `"shh"`, `"sss"` segments | hiss/breath transcribed as words | low-confidence + short-segment gate |
| `"krrp"`, `"fff"` tokens | impulse noise hallucinations | vowel-less junk-token filter |
| `"the the the"` | STT re-decoding during noise bursts | repeat collapse |
| `"um"`, `"uh"`, `"erm"` | actual filler speech | filler dictionary (+ custom list) |
| Whole garbage segments | background speech / TV bleed | segment confidence threshold |

Everything runs **on-device, synchronously, with zero network calls** — the speech engine's own network behavior is unchanged.

## Configuration reference

```ts
interface HushConfig {
  locale?: string;            // BCP-47, default "en-US"
  interimResults?: boolean;   // default true
  continuous?: boolean;       // default true (auto-restarts engine)
  audio?: {
    noiseSuppression?: boolean; // default true
    echoCancellation?: boolean; // default true
    autoGainControl?: boolean;  // default true
    highPassHz?: number;        // web only, default 90
    gateThresholdDb?: number;   // web only, default -50
  };
  text?: {
    minConfidence?: number;     // default 0.35
    removeFillers?: boolean;    // default true
    customFillers?: string[];
    collapseRepeats?: boolean;  // default true
    dropJunkTokens?: boolean;   // default true
    minSegmentWords?: number;   // default 1
    tidy?: boolean;             // default true
  };
}
```

Check what a device actually supports:

```ts
const caps = await hush.capabilities();
// { speechToText, platformNoiseSuppression, echoCancellation, confidenceScores, platform }
```

## Development

```sh
npm install
npm run typecheck
npm test          # 8 unit tests for the text denoiser
npm run build
```

## Roadmap

- [ ] RNNoise (WASM/NDK) as an optional deep-learning suppression stage
- [ ] Expo config plugin
- [ ] Per-language filler dictionaries (ml-IN, hi-IN, …)
- [ ] Vosk/Whisper backend for fully offline STT on all platforms

## License

MIT © Adhidev Udayakumar
