#pragma once
// ─── Audio module ────────────────────────────────────────────────────────────
//
// One FreeRTOS task at prio 1 owns the mic. It samples a window, runs an FFT,
// extracts an RMS level, dominant pitch, MAD (DeafDoorbell metric), and 8
// logarithmic bands, and writes them into `g_snap` (guarded by `g_snapMu`).
//
namespace audio {

constexpr int   SAMPLE_RATE      = 16000;
constexpr int   FFT_N            = 256;
constexpr int   BAND_COUNT       = 8;
constexpr float DC_BLOCK         = 0.997f;   // HPF to kill DC offset from MAX4466
constexpr float ANALOG_MAD_SCALE = 8.0f;     // Matches DeafDoorbell's 0..30000 MAD scale

// Band edges as FFT bin indices. With 16 kHz / 256 = 62.5 Hz/bin, this gives:
//   0: 62-187 Hz, 1: 187-375, 2: 375-687, 3: 687-1250,
//   4: 1250-2375, 5: 2375-4500, 6: 4500-7500, 7: 7500-8000
static const uint8_t kBandEdge[BAND_COUNT + 1] =
    { 1, 3, 6, 11, 20, 38, 72, 120, 128 };

struct Snap {
    float vu      = 0.0f;
    float peak    = 0.0f;
    float pitch   = 0.0f;
    float beat    = 0.0f;
    float mad     = 0.0f;
    float madPeak = 0.0f;
    int   rawAdc  = 0;
    float bands[BAND_COUNT] = {0};
    float hz[BAND_COUNT] = {0};
    float magnitudes[BAND_COUNT] = {0};
    uint32_t sequence = 0;
};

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
            Serial.printf("Mic DO weak pull-up test L/R=%lu/%lu (zero before probe)\n",
                          (unsigned long)left, (unsigned long)right);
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
    float madSum = 0.0f;
    for (int i = 0; i < FFT_N; i++) {
        float s = (float)(i2sBuf[i] >> 8);        // -2^23..2^23
        float x = s - dcState;
        dcState = dcState + (1.0f - DC_BLOCK) * x;
        float norm = x * (1.0f / 8388608.0f);    // → ~[-1, 1]
        out[i] = norm;
        madSum += fabsf(norm) * 2048.0f;
    }
    rawMadOut = (madSum / (float)FFT_N) * ANALOG_MAD_SCALE * settings.micGain;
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

// ── Task ──
static float vReal[FFT_N];
static float vImag[FFT_N];
static ArduinoFFT<float> g_fft(vReal, vImag, FFT_N, (float)SAMPLE_RATE);

static void audioTask(void*) {
    if (g_rmtAdcMu && settings.micSource == 2) xSemaphoreTake(g_rmtAdcMu, portMAX_DELAY);
    float dcState = 0;
    if (settings.micSource == 2) {
#ifndef EMBER_C6
        dmaRunning = beginAnalog(settings.micADCPin);
        Serial.println(dmaRunning ? "ADC: DMA 16 kHz" : "ADC: polling fallback");
        if (!dmaRunning)
#endif
            dcState = analogRead(settings.micADCPin);
    }
    if (g_rmtAdcMu && settings.micSource == 2) xSemaphoreGive(g_rmtAdcMu);
    float iirPrevIn  = dcState;
    float iirPrevOut = 0.0f;
    float bandsSmoothed[BAND_COUNT] = {0};
    float vuSmoothed  = 0.0f;
    float madSmoothed = 0.0f;
    float peakLevel   = 0.0f;
    float beatLevel   = 0.0f;
    float prevVU      = 0.0f;
    uint32_t lastAudioMs = millis();

    g_audioRunning = true;
    Serial.printf("audio: source=%d running (ADC=%d, softGND=%d)\n",
                  settings.micSource, settings.micADCPin, settings.micGndPin);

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

        if (rawMad > 65000.0f) rawMad = 65000.0f;

        // FFT setup: imag = 0, then window/compute/magnitudes.
        memset(vImag, 0, sizeof(vImag));
        g_fft.windowing(FFTWindow::Hamming, FFTDirection::Forward);
        g_fft.compute(FFTDirection::Forward);
        g_fft.complexToMagnitude();

        float bandsNew[BAND_COUNT], hz[BAND_COUNT], magnitudes[BAND_COUNT];
        float bandSum = 0;
        int   bandPeakIdx = 0;
        float bandPeak    = 0;
        for (int b = 0; b < BAND_COUNT; b++) {
            int  a = kBandEdge[b], z = kBandEdge[b+1];
            float sum = 0;
            int strongest = a;
            for (int k = a; k < z; k++) {
                sum += vReal[k];
                if (vReal[k]>vReal[strongest]) strongest = k;
            }
            hz[b] = strongest * ((float)SAMPLE_RATE / FFT_N);
            magnitudes[b] = vReal[strongest];
            float mag = sum / (float)(z - a);
            // Samples are normalized in [-1, 1], so scale normalized FFT magnitudes into usable curves.
            float shaped = log1pf(mag * 0.85f) * settings.micGain;
            if (shaped < 0) shaped = 0;
            if (shaped > 1) shaped = 1;
            bandsNew[b] = shaped;
            bandSum += shaped;
            if (shaped > bandPeak) { bandPeak = shaped; bandPeakIdx = b; }
        }

        float vuNew = bandSum / (float)BAND_COUNT;
        float pitchNew = (float)bandPeakIdx / (float)(BAND_COUNT - 1);

        // EMA smoothing (settings.micSmoothing in 0..0.95).
        float a = settings.micSmoothing;
        if (a < 0) a = 0; if (a > 0.95f) a = 0.95f;
        float oneMinusA = 1.0f - a;
        for (int b = 0; b < BAND_COUNT; b++) {
            bandsSmoothed[b] = bandsSmoothed[b] * a + bandsNew[b] * oneMinusA;
        }
        vuSmoothed  = vuSmoothed  * a + vuNew  * oneMinusA;
        madSmoothed = madSmoothed * 0.45f + rawMad * 0.55f;

        // Peak with dt-scaled slow decay.
        if (vuSmoothed > peakLevel) peakLevel = vuSmoothed;
        else                        peakLevel *= expf(-dt * 2.5f);

        // Beat: trigger when level rises sharply, then decay quickly (dt-scaled).
        float dv = vuSmoothed - prevVU;
        if (dv > 0.08f) beatLevel = 1.0f;
        else            beatLevel *= expf(-dt * 8.0f);
        prevVU = vuSmoothed;

        // Publish.
        portENTER_CRITICAL(&g_snapMu);
        g_snap.vu     = vuSmoothed;
        g_snap.peak   = peakLevel;
        g_snap.pitch  = pitchNew;
        g_snap.beat   = beatLevel;
        ++g_snap.sequence;
        memcpy(g_snap.hz,hz,sizeof(hz));
        memcpy(g_snap.magnitudes,magnitudes,sizeof(magnitudes));
        g_snap.mad    = madSmoothed;
        g_snap.rawAdc = lastAdc;
        if (rawMad > g_snap.madPeak) g_snap.madPeak = rawMad;
        for (int b = 0; b < BAND_COUNT; b++) g_snap.bands[b] = bandsSmoothed[b];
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
    if (!msg.isEmpty()) Serial.println(msg);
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
            Serial.printf("audio: soft GND enabled on GPIO %d\n", settings.micGndPin);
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

// ─── Live program (atomic swap) ──────────────────────────────────────────────
std::atomic<vm::Program*> g_program{nullptr};

static void installProgram(vm::Program* p) {
    if (g_progMu) xSemaphoreTake(g_progMu, portMAX_DELAY);
    vm::Program* old = g_program.exchange(p, std::memory_order_relaxed);
    if (g_progMu) xSemaphoreGive(g_progMu);
    if (old) delete old;
}

static bool recompile(const String& source, String& errOut) {
    String command = source;
    command.trim();
    if (command == "cymaticCube();") {
        auto p = new vm::Program();
        p->cymatic = true;
        installProgram(p);
        errOut = "";
        return true;
    }
    vm::Compiler c(source);
    for (int i=0;i<kShowcaseCount;i++) {
        if (command==kShowcasePatterns[i].code) {
            c.prog.preset=i;
            c.prog.reactive=command.indexOf("band(")>=0 || command.indexOf("vu(")>=0 ||
                command.indexOf("beat(")>=0 || command.indexOf("pitch(")>=0 ||
                command.indexOf("bass(")>=0 || command.indexOf("mid(")>=0 || command.indexOf("treble(")>=0;
            c.prog.sun=!strcmp(kShowcasePatterns[i].name,"Bass Sun");
            break;
        }
    }
    if (!c.compile()) {
        errOut = c.err;
        return false;
    }
    installProgram(new vm::Program(std::move(c.prog)));
    errOut = "";
    return true;
}

