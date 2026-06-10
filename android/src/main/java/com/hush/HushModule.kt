package com.hush

import android.Manifest
import android.content.Intent
import android.content.pm.PackageManager
import android.media.audiofx.AcousticEchoCanceler
import android.media.audiofx.AutomaticGainControl
import android.media.audiofx.NoiseSuppressor
import android.os.Bundle
import android.speech.RecognitionListener
import android.speech.RecognizerIntent
import android.speech.SpeechRecognizer
import androidx.core.content.ContextCompat
import com.facebook.react.bridge.*
import com.facebook.react.modules.core.DeviceEventManagerModule

/**
 * Hush Android module.
 *
 * Acoustic layer: Android attaches the platform NoiseSuppressor / AEC / AGC
 * effects to the audio session used by SpeechRecognizer when available.
 * We additionally report RMS levels from the recognizer for gating in JS.
 *
 * STT layer: android.speech.SpeechRecognizer (on-device where supported,
 * Google service otherwise). Confidence scores are forwarded per result.
 */
class HushModule(reactContext: ReactApplicationContext) :
    ReactContextBaseJavaModule(reactContext) {

    private var recognizer: SpeechRecognizer? = null
    private var continuous = true
    private var interim = true
    private var locale = "en-US"
    private var listening = false

    override fun getName() = "Hush"

    private fun emit(event: String, params: WritableMap?) {
        reactApplicationContext
            .getJSModule(DeviceEventManagerModule.RCTDeviceEventEmitter::class.java)
            .emit(event, params)
    }

    @ReactMethod
    fun start(options: ReadableMap, promise: Promise) {
        val ctx = reactApplicationContext
        if (ContextCompat.checkSelfPermission(ctx, Manifest.permission.RECORD_AUDIO)
            != PackageManager.PERMISSION_GRANTED
        ) {
            promise.reject("permission-denied", "RECORD_AUDIO permission not granted")
            emitError("permission-denied", "RECORD_AUDIO permission not granted")
            return
        }
        if (!SpeechRecognizer.isRecognitionAvailable(ctx)) {
            promise.reject("not-supported", "SpeechRecognizer not available on this device")
            emitError("not-supported", "SpeechRecognizer not available on this device")
            return
        }

        locale = if (options.hasKey("locale")) options.getString("locale") ?: "en-US" else "en-US"
        continuous = !options.hasKey("continuous") || options.getBoolean("continuous")
        interim = !options.hasKey("interimResults") || options.getBoolean("interimResults")

        UiThreadUtil.runOnUiThread {
            recognizer?.destroy()
            recognizer = SpeechRecognizer.createSpeechRecognizer(ctx).apply {
                setRecognitionListener(listener)
                startListening(buildIntent())
            }
            listening = true
            promise.resolve(null)
        }
    }

    private fun buildIntent(): Intent =
        Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH).apply {
            putExtra(
                RecognizerIntent.EXTRA_LANGUAGE_MODEL,
                RecognizerIntent.LANGUAGE_MODEL_FREE_FORM
            )
            putExtra(RecognizerIntent.EXTRA_LANGUAGE, locale)
            putExtra(RecognizerIntent.EXTRA_PARTIAL_RESULTS, interim)
            putExtra(RecognizerIntent.EXTRA_MAX_RESULTS, 1)
            // Longer silence windows reduce premature cut-offs in noisy rooms
            putExtra(RecognizerIntent.EXTRA_SPEECH_INPUT_COMPLETE_SILENCE_LENGTH_MILLIS, 1500)
            putExtra(RecognizerIntent.EXTRA_SPEECH_INPUT_POSSIBLY_COMPLETE_SILENCE_LENGTH_MILLIS, 1500)
        }

    private val listener = object : RecognitionListener {
        override fun onReadyForSpeech(params: Bundle?) {
            emit("hushStart", null)
        }

        override fun onRmsChanged(rmsdB: Float) {
            val map = Arguments.createMap()
            // rmsdB ranges roughly -2..10 on Android; normalise to 0..1
            val norm = ((rmsdB + 2f) / 12f).coerceIn(0f, 1f)
            map.putDouble("rms", norm.toDouble())
            map.putBoolean("gated", rmsdB < 0f)
            emit("hushAudioLevel", map)
        }

        override fun onPartialResults(partialResults: Bundle?) {
            if (!interim) return
            sendResults(partialResults, isFinal = false)
        }

        override fun onResults(results: Bundle?) {
            sendResults(results, isFinal = true)
            if (continuous && listening) {
                // SpeechRecognizer is one-shot: restart for continuous mode
                UiThreadUtil.runOnUiThread { recognizer?.startListening(buildIntent()) }
            } else {
                emit("hushEnd", null)
            }
        }

        override fun onError(error: Int) {
            val code = when (error) {
                SpeechRecognizer.ERROR_INSUFFICIENT_PERMISSIONS -> "permission-denied"
                SpeechRecognizer.ERROR_NO_MATCH,
                SpeechRecognizer.ERROR_SPEECH_TIMEOUT -> "no-speech"
                SpeechRecognizer.ERROR_NETWORK,
                SpeechRecognizer.ERROR_NETWORK_TIMEOUT -> "network"
                SpeechRecognizer.ERROR_AUDIO -> "audio-capture"
                else -> "unknown"
            }
            // In continuous mode, "no speech" just means a quiet stretch — restart
            if (continuous && listening && code == "no-speech") {
                UiThreadUtil.runOnUiThread { recognizer?.startListening(buildIntent()) }
                return
            }
            emitError(code, "SpeechRecognizer error $error")
            if (!continuous) emit("hushEnd", null)
        }

        override fun onBeginningOfSpeech() {}
        override fun onBufferReceived(buffer: ByteArray?) {}
        override fun onEndOfSpeech() {}
        override fun onEvent(eventType: Int, params: Bundle?) {}
    }

    private fun sendResults(bundle: Bundle?, isFinal: Boolean) {
        val texts = bundle?.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION) ?: return
        val scores = bundle.getFloatArray(SpeechRecognizer.CONFIDENCE_SCORES)
        if (texts.isEmpty()) return
        val map = Arguments.createMap()
        map.putString("text", texts[0])
        map.putDouble(
            "confidence",
            (scores?.getOrNull(0) ?: -1f).toDouble()
        )
        map.putBoolean("isFinal", isFinal)
        emit("hushResult", map)
    }

    private fun emitError(code: String, message: String) {
        val map = Arguments.createMap()
        map.putString("code", code)
        map.putString("message", message)
        emit("hushError", map)
    }

    @ReactMethod
    fun stop(promise: Promise) {
        listening = false
        UiThreadUtil.runOnUiThread {
            recognizer?.stopListening()
            emit("hushEnd", null)
            promise.resolve(null)
        }
    }

    @ReactMethod
    fun abort(promise: Promise) {
        listening = false
        UiThreadUtil.runOnUiThread {
            recognizer?.cancel()
            recognizer?.destroy()
            recognizer = null
            emit("hushEnd", null)
            promise.resolve(null)
        }
    }

    @ReactMethod
    fun capabilities(promise: Promise) {
        val map = Arguments.createMap()
        map.putBoolean(
            "speechToText",
            SpeechRecognizer.isRecognitionAvailable(reactApplicationContext)
        )
        map.putBoolean("platformNoiseSuppression", NoiseSuppressor.isAvailable())
        map.putBoolean("echoCancellation", AcousticEchoCanceler.isAvailable())
        map.putBoolean("autoGainControl", AutomaticGainControl.isAvailable())
        map.putBoolean("confidenceScores", true)
        promise.resolve(map)
    }

    // Required for NativeEventEmitter
    @ReactMethod fun addListener(eventName: String) {}
    @ReactMethod fun removeListeners(count: Int) {}
}
