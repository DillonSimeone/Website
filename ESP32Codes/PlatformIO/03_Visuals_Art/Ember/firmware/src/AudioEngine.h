#include <FieldTrace.h>
#pragma once
// ─── Audio module ────────────────────────────────────────────────────────────
//
// One FreeRTOS task at prio 1 owns the mic. It samples a window, runs an FFT,
// extracts an RMS level, dominant pitch, MAD (DeafDoorbell metric), and 8
// logarithmic bands, and writes them into `g_snap` (guarded by `g_snapMu`).
//
#include "AudioAnalysis.h"
namespace audio {
static Snap                g_snap;
static portMUX_TYPE        g_snapMu = portMUX_INITIALIZER_UNLOCKED;
static volatile bool       g_audioRunning = false;
static TaskHandle_t        g_audioTaskHandle = nullptr;

float vu()     { float v; portENTER_CRITICAL(&g_snapMu); v = g_snap.vu;     portEXIT_CRITICAL(&g_snapMu); return v; }
float peak()   { float v; portENTER_CRITICAL(&g_snapMu); v = g_snap.peak;   portEXIT_CRITICAL(&g_snapMu); return v; }
float pitch()  { float v; portENTER_CRITICAL(&g_snapMu); v = g_snap.pitch;  portEXIT_CRITICAL(&g_snapMu); return v; }
float beat()   { float v; portENTER_CRITICAL(&g_snapMu); v = g_snap.beat;   portEXIT_CRITICAL(&g_snapMu); return v; }
float mad()    { float v; portENTER_CRITICAL(&g_snapMu); v = g_snap.mad;    portEXIT_CRITICAL(&g_snapMu); return v; }
int   rawAdc() { int   v; portENTER_CRITICAL(&g_snapMu); v = g_snap.rawAdc; portEXIT_CRITICAL(&g_snapMu); return v; }
float band(int n) {
    if (n < 0) n = 0; if (n >= BAND_COUNT) n = BAND_COUNT - 1;
    float v; portENTER_CRITICAL(&g_snapMu); v = g_snap.bands[n]; portEXIT_CRITICAL(&g_snapMu); return v;
}

void getSnap(Snap& dst, bool resetMadPeak = false) {
    portENTER_CRITICAL(&g_snapMu);
    dst = g_snap;
    if (resetMadPeak) g_snap.madPeak = g_snap.mad;
    portEXIT_CRITICAL(&g_snapMu);
}

#ifdef EMBER_C6
#include "C6Mic.h"
#endif
static bool setupI2S() {
    if (settings.micSel >= 0) {
        pinMode(settings.micSel, OUTPUT);
        digitalWrite(settings.micSel, LOW);
    }
#ifdef EMBER_C6
    return beginMic();
#else
    i2s_config_t cfg = {};
    cfg.mode                 = (i2s_mode_t)(I2S_MODE_MASTER | I2S_MODE_RX);
    cfg.sample_rate          = SAMPLE_RATE;
    cfg.bits_per_sample      = I2S_BITS_PER_SAMPLE_32BIT;
    cfg.channel_format       = I2S_CHANNEL_FMT_ONLY_LEFT;
    cfg.communication_format = (i2s_comm_format_t)I2S_COMM_FORMAT_STAND_I2S;
    cfg.intr_alloc_flags     = ESP_INTR_FLAG_LEVEL1;
    cfg.dma_buf_count        = 4;
    cfg.dma_buf_len          = 256;
    cfg.use_apll             = false;
    cfg.tx_desc_auto_clear   = false;
    cfg.fixed_mclk           = 0;

    if (i2s_driver_install(I2S_NUM_0, &cfg, 0, nullptr) != ESP_OK) return false;

    i2s_pin_config_t pins = {};
    pins.mck_io_num = I2S_PIN_NO_CHANGE;
    pins.bck_io_num   = settings.micBCLK;
    pins.ws_io_num    = settings.micWS;
    pins.data_out_num = I2S_PIN_NO_CHANGE;
    pins.data_in_num  = settings.micData;
    if (i2s_set_pin(I2S_NUM_0, &pins) != ESP_OK) {
        i2s_driver_uninstall(I2S_NUM_0);
        return false;
    }
    return true;
#endif
}

static bool isADC1Gpio(int gpio) { return validPin(gpio) && gpio <= 4; }

// ── Sampling ──
#ifdef EMBER_C6
static int32_t stereo[FFT_N * 2];
static volatile uint32_t blocks, failures, leftPeak, rightPeak;
#endif
static int32_t i2sBuf[FFT_N];

static bool sampleI2S(float* out, float& dcState, float& rawMadOut) {
#ifdef EMBER_C6
    // Read complete 64-clock frames and monitor both slots for wiring diagnostics.
    size_t received = 0;
    if (i2s_channel_read(rx, stereo, sizeof(stereo), &received, 60) != ESP_OK ||
        received != sizeof(stereo)) {
        ++failures;
        return false;
    }
    uint32_t left = 0, right = 0;
    for (int i = 0; i < FFT_N; ++i) {
        i2sBuf[i] = stereo[2*i];
        left = max(left, (uint32_t)abs(stereo[2*i] >> 8));
        right = max(right, (uint32_t)abs(stereo[2*i+1] >> 8));
    }
    // After 64 consecutive bit-for-bit zero blocks, briefly bias the
    // input with the chip's weak pull-up. Discard probe and queued frames.
    static int zeros = 0, probe = 0;
    static bool tested = false;
    if (!tested && !probe) zeros = (left || right) ? 0 : zeros + 1;
    if (!tested && zeros >= 64) {
        const auto pin = (gpio_num_t)settings.micData;
        if (probe == 0) gpio_pullup_en(pin);
        if (++probe == 10) {
            gpio_pullup_dis(pin);
            C3_TRACE(Serial.printf("Mic DO weak pull-up test L/R=%lu/%lu (zero before probe)\n",
                          (unsigned long)left, (unsigned long)right));
        }
        if (probe == 20) {
            tested = true;
            probe = 0;
            ++blocks;
        }
        return false;
    }
    leftPeak = left;
    rightPeak = right;
    ++blocks;
#else
    int got = 0;
    uint32_t deadline = millis() + 60;
    while (got < FFT_N && (int32_t)(millis() - deadline) < 0) {
        size_t bytesRead = 0;
        size_t want = (size_t)(FFT_N - got) * sizeof(int32_t);
        if (i2s_read(I2S_NUM_0, i2sBuf + got, want, &bytesRead, pdMS_TO_TICKS(25)) != ESP_OK)
            return false;
        got += (int)(bytesRead / sizeof(int32_t));
    }
    if (got < FFT_N) return false;
#endif
    rawMadOut = normalizeBlock(i2sBuf, out, dcState, settings.micGain);
    return true;
}

#ifndef EMBER_C6
#include "C3Analog.h"
#endif
static bool sampleADC(float* out, float& dcState, float& iirPrevIn, float& iirPrevOut, float& rawMadOut, int& rawAdcOut) {
    float madSum = 0.0f;
#ifndef EMBER_C6
    if (dmaRunning) return readAnalog(out, iirPrevIn, iirPrevOut, rawMadOut, rawAdcOut);
#endif
    int lastSample = 0;
    constexpr int kChunk = 32;
    for (int base = 0; base < FFT_N; base += kChunk) {
        int limit = base + kChunk;
        if (limit > FFT_N) limit = FFT_N;
        if (g_rmtAdcMu) xSemaphoreTake(g_rmtAdcMu, portMAX_DELAY);
        int64_t chunkT0 = esp_timer_get_time();
        for (int i = base; i < limit; i++) {
            int v = analogRead(settings.micADCPin);
            lastSample = v;
            float inSample = (float)v;

            // DC-blocking IIR high-pass filter (~78Hz cutoff at 16kHz)
            float iirOut = inSample - iirPrevIn + (0.97f * iirPrevOut);
            iirPrevIn  = inSample;
            iirPrevOut = iirOut;
            madSum += fabsf(iirOut);

            // Ember FFT normalized sample
            float x = inSample - dcState;
            dcState = dcState + (1.0f - DC_BLOCK) * x;
            out[i] = x * (1.0f / 2048.0f);

            int64_t targetUs = chunkT0 + (((int64_t)(i - base + 1) * 1000000LL) / SAMPLE_RATE);
            int64_t remUs = targetUs - esp_timer_get_time();
            if (remUs > 0 && remUs < 500) delayMicroseconds((uint32_t)remUs);
        }
        if (g_rmtAdcMu) xSemaphoreGive(g_rmtAdcMu);
        // Yield cleanly to same-priority loopTask so auto-cycle, WS pushes, and OTA stay responsive.
        if (base == 96) vTaskDelay(1);
        else taskYIELD();
    }

    rawAdcOut = lastSample;
    rawMadOut = (madSum / (float)FFT_N) * ANALOG_MAD_SCALE * settings.micGain;
    return true;
}

static void audioTask(void*) {
    if (g_rmtAdcMu && settings.micSource == 2) xSemaphoreTake(g_rmtAdcMu, portMAX_DELAY);
    float dcState = 0;
    if (settings.micSource == 2) {
#ifndef EMBER_C6
        dmaRunning = beginAnalog(settings.micADCPin);
        C3_TRACE(Serial.println(dmaRunning ? "ADC: DMA 16 kHz" : "ADC: polling fallback"));
        if (!dmaRunning)
#endif
            dcState = analogRead(settings.micADCPin);
    }
    if (g_rmtAdcMu && settings.micSource == 2) xSemaphoreGive(g_rmtAdcMu);
    float iirPrevIn  = dcState;
    float iirPrevOut = 0.0f;
    Analysis analysis;
    Snap frame;
    uint32_t lastAudioMs = millis();

    g_audioRunning = true;
    C3_TRACE(Serial.printf("audio: source=%d running (ADC=%d, softGND=%d)\n",
                  settings.micSource, settings.micADCPin, settings.micGndPin));

    while (g_audioRunning) {
        if (g_otaInProgress) { lastAudioMs = millis(); vTaskDelay(pdMS_TO_TICKS(25)); continue; }
        bool  ok     = false;
        float rawMad = 0.0f;
        int   lastAdc = 0;
        if (settings.micSource == 1)      ok = sampleI2S(vReal, dcState, rawMad);
        else if (settings.micSource == 2) ok = sampleADC(vReal, dcState, iirPrevIn, iirPrevOut, rawMad, lastAdc);
        if (!ok) { lastAudioMs = millis(); vTaskDelay(pdMS_TO_TICKS(50)); continue; }

        uint32_t nowMs = millis();
        float dt = (nowMs - lastAudioMs) * 0.001f;
        if (dt < 0.0f) dt = 0.0f;
        if (dt > 0.5f) dt = 0.5f;
        lastAudioMs = nowMs;

        frame.madPeak = 0;
        analysis.process(frame, rawMad, lastAdc, dt, settings.micGain, settings.micSmoothing);
        portENTER_CRITICAL(&g_snapMu);
        if (g_snap.madPeak > frame.madPeak) {
            frame.madPeak = g_snap.madPeak;
        }
        g_snap = frame;
        portEXIT_CRITICAL(&g_snapMu);

        // CRITICAL on single-core ESP32-C3: yield to FreeRTOS scheduler so
        // RenderTask (prio 2) and loop() can run without starvation!
        vTaskDelay(1);
    }

#ifdef EMBER_C6
    endMic();
#else
    if (dmaRunning) { adc_digi_stop(); adc_digi_deinitialize(); dmaRunning = false; }
    if (settings.micSource == 1) i2s_driver_uninstall(I2S_NUM_0);
#endif

    g_audioTaskHandle = nullptr;
    vTaskDelete(nullptr);
}

static void setAudioError(const String& msg) {
    if (g_stateMu) xSemaphoreTake(g_stateMu, portMAX_DELAY);
    g_audioError = msg;
    if (g_stateMu) xSemaphoreGive(g_stateMu);
    if (!msg.isEmpty()) C3_TRACE(Serial.println(msg));
}

static void start() {
    if (g_audioTaskHandle) return;
    setAudioError("");
    if (settings.micSource == 0) return;

    if (settings.micSource == 1) {
        if (settings.micBCLK == settings.pixelPin ||
            settings.micWS   == settings.pixelPin ||
            settings.micData == settings.pixelPin) {
            setAudioError("audio: I2S pins (" + String(settings.micBCLK) + "," +
                          String(settings.micWS) + "," + String(settings.micData) +
                          ") collide with LED pin " + String(settings.pixelPin));
            return;
        }
        if (settings.micBCLK == settings.micWS ||
            settings.micBCLK == settings.micData ||
            settings.micWS   == settings.micData) {
            setAudioError("audio: duplicate I2S pins (" + String(settings.micBCLK) + "," +
                          String(settings.micWS) + "," + String(settings.micData) + ")");
            return;
        }
        int pins[] = {settings.pixelPin, settings.mirrorA, settings.mirrorB,
                      settings.micBCLK, settings.micWS, settings.micData, settings.micSel};
        uint32_t used = 0;
        for (int i = 0; i < 7; ++i) {
            int p = pins[i];
            if (p == -1 && (i == 1 || i == 2 || i == 6)) continue;
            if (!validPin(p) || (used & (1UL << p))) {
                setAudioError("audio: invalid or shared GPIO " + String(p));
                return;
            }
            used |= 1UL << p;
        }
        if (!setupI2S()) {
            setAudioError("audio: I2S setup failed");
            return;
        }
    } else if (settings.micSource == 2) {
        if (!isADC1Gpio(settings.micADCPin)) {
            setAudioError("audio: GPIO " + String(settings.micADCPin) + " is not ADC1 (use 0-4)");
            return;
        }
        if (settings.micADCPin == settings.pixelPin || settings.micADCPin == settings.mirrorA || settings.micADCPin == settings.mirrorB) {
            setAudioError("audio: ADC pin " + String(settings.micADCPin) +
                          " collides with LED pin " + String(settings.pixelPin));
            return;
        }
        // Assert soft ground on micGndPin (e.g. GPIO 4) when valid and not colliding
        if (settings.micGndPin >= 0 && validPin(settings.micGndPin) && settings.micGndPin != settings.mirrorA && settings.micGndPin != settings.mirrorB &&
            settings.micGndPin != settings.pixelPin &&
            settings.micGndPin != settings.micADCPin) {
            pinMode(settings.micGndPin, OUTPUT);
            digitalWrite(settings.micGndPin, LOW);
            C3_TRACE(Serial.printf("audio: soft GND enabled on GPIO %d\n", settings.micGndPin));
        } else if (settings.micGndPin >= 0) {
            setAudioError("audio: Soft GND pin " + String(settings.micGndPin) + " collides or invalid; disabled");
        }
        pinMode(settings.micADCPin, INPUT);
        analogReadResolution(12);
        analogSetPinAttenuation(settings.micADCPin, ADC_11db);
    }

    // Priority 1 so RenderTask (Priority 2) and AsyncTCP (Priority 3) preempt audio cleanly
    xTaskCreatePinnedToCore(audioTask, "audio", 6144, nullptr, 1, &g_audioTaskHandle, 0);
}

} // namespace audio
