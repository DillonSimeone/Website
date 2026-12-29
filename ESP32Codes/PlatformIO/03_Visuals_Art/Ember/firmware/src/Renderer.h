#pragma once
// Native RMT driver + renderTask
// ─── Native ESP-IDF RMT WS2812B Driver (ESP32-C3 safe) ──────────────────────
static uint8_t  g_grbBuf[MAX_PIXELS * 3];
static bool     g_rmtInited  = false;

#ifdef EMBER_C6
#include "MirrorOutput.h"
#else
static void IRAM_ATTR ws2812_rmt_adapter(const void* src, rmt_item32_t* dest,
                                         size_t src_size, size_t wanted_num,
                                         size_t* translated_size, size_t* item_num) {
    if (src == nullptr || dest == nullptr) {
        *translated_size = 0;
        *item_num = 0;
        return;
    }
    // 80MHz APB / clk_div 2 = 40MHz (25ns per tick)
    // WS2812B: T0H=400ns (16), T0L=850ns (34); T1H=800ns (32), T1L=450ns (18)
    const rmt_item32_t bit0 = {{{ 16, 1, 34, 0 }}};
    const rmt_item32_t bit1 = {{{ 32, 1, 18, 0 }}};
    size_t size = 0;
    size_t num  = 0;
    const uint8_t* psrc = (const uint8_t*)src;
    rmt_item32_t* pdest = dest;
    while (size < src_size && (num + 8) <= wanted_num) {
        uint8_t b = *psrc++;
        for (int i = 0; i < 8; i++) {
            pdest->val = (b & 0x80) ? bit1.val : bit0.val;
            pdest++;
            b <<= 1;
        }
        num += 8;
        size++;
    }
    *translated_size = size;
    *item_num = num;
}

#endif
static bool g_stripIsBlack = false;

#include "BrownoutGuard.h"

static uint32_t ledFrames = 0;

#include "PixelOutput.h"
static void showStrip(bool forceSend = false, int countOverride = -1) {
    if (!g_rmtInited) return;
    const int n = constrain((countOverride > 0) ? countOverride : settings.pixelCount, 1, MAX_PIXELS);
    const bool allBlack = packPixels(leds, g_grbBuf, n, settings.brightness, settings.powerCap, g_brownoutLockout);
    if (allBlack && g_stripIsBlack && !forceSend) {
        return;
    }
    g_stripIsBlack = allBlack;
    if (g_rmtAdcMu) xSemaphoreTake(g_rmtAdcMu, portMAX_DELAY);
    if (!g_otaInProgress) {
#ifdef EMBER_C6
        writePixels(g_grbBuf, n * 3);
#else
        rmt_write_sample(RMT_CHANNEL_0, g_grbBuf, n * 3, true);
#endif
        ++ledFrames;
        delayMicroseconds(60);
    }
    if (g_rmtAdcMu) xSemaphoreGive(g_rmtAdcMu);
}

static void initFastLED() {
#ifdef EMBER_C6
    g_rmtInited = beginPixels();
    if (!g_rmtInited) Serial.println("RMT init failed");
#else
    if (g_rmtInited) {
        rmt_driver_uninstall(RMT_CHANNEL_0);
        g_rmtInited = false;
    }
    memset(leds, 0, sizeof(leds));
    memset(g_grbBuf, 0, sizeof(g_grbBuf));

    rmt_config_t config = {};
    config.rmt_mode = RMT_MODE_TX;
    config.channel = RMT_CHANNEL_0;
    config.gpio_num = (gpio_num_t)settings.pixelPin;
    config.clk_div = 2; // 40MHz (25ns tick)
    config.mem_block_num = 2; // Use both TX blocks (96 words) on ESP32-C3
    config.tx_config.loop_en = false;
    config.tx_config.carrier_en = false;
    config.tx_config.idle_output_en = true;
    config.tx_config.idle_level = RMT_IDLE_LEVEL_LOW;

    if (rmt_config(&config) == ESP_OK &&
        rmt_driver_install(RMT_CHANNEL_0, 0, 0) == ESP_OK &&
        rmt_translator_init(RMT_CHANNEL_0, ws2812_rmt_adapter) == ESP_OK) {
        g_rmtInited = true;
    } else {
        Serial.println("RMT WS2812B init failed");
    }

#endif
    fill_solid(leds, MAX_PIXELS, CRGB::Black);
    showStrip(true, settings.pixelCount);
}

// Quintic smootherstep, then gamma 2.2 so WS2812 steps look even.
static float shapeGateEnvelope(float lin) {
    if (lin <= 0.0f) return 0.0f;
    if (lin >= 1.0f) return 1.0f;
    float shaped = lin * lin * lin * (lin * (lin * 6.0f - 15.0f) + 10.0f);
    return powf(shaped, 2.2f);
}

#include "PixelFrame.h"

static void renderTask(void*) {
    uint32_t frameCounter = 0, previousWrites = ledFrames, activeUs = 0;
    uint32_t         lastFpsTick  = millis();
    uint32_t         lastFrameMs  = millis();
    static FrameState frame;

    for (;;) {
        if (g_otaInProgress) {
            lastFrameMs = millis();
            vTaskDelay(pdMS_TO_TICKS(20));
            continue;
        }

        const int64_t frameStartUs = esp_timer_get_time();
        uint32_t frameStartMs = millis();
        uint32_t now = frameStartMs;
        float dt = (now - lastFrameMs) * 0.001f;
        if (dt < 0.0f) dt = 0.0f;
        if (dt > 0.1f) dt = 0.1f;
        lastFrameMs = now;

        // ── Audio Gate Envelope (attack ~2s, release ~3.5s, 400ms quiet hold) ──
        float env = 1.0f;
        if (settings.audioGateEnabled && settings.micSource != 0) {
            float curMad = audio::mad();
            float threshX = (float)settings.gateThreshold;
            float threshY = threshX * 0.85f; // Hysteresis floor Y = 85% of X

            if (curMad >= threshX) {
                g_gateActive = true;
                g_gateQuietTiming = false;
            } else if (curMad < threshY) {
                if (g_gateActive) {
                    if (!g_gateQuietTiming) {
                        g_gateQuietTiming = true;
                        g_gateQuietSince = now;
                    } else if ((uint32_t)(now - g_gateQuietSince) >= 400) {
                        g_gateActive = false;
                        g_gateQuietTiming = false;
                    }
                }
            } else {
                // Between Y and X: keep the current state and don't start the release hold.
                g_gateQuietTiming = false;
            }

            float lin = g_gateLinear;
            if (g_gateActive) {
                lin += dt * 0.5f; // +0.5/sec -> ~2.0 seconds for 0 -> 1
                if (lin > 1.0f) lin = 1.0f;
            } else {
                lin -= dt * 0.28f; // -0.28/sec -> ~3.5 seconds for 1 -> 0
                if (lin < 0.0f) lin = 0.0f;
            }
            g_gateLinear = lin;
            env = shapeGateEnvelope(lin);
            g_gateEnvelope = env;
        } else {
            g_gateActive      = true;
            g_gateLinear      = 1.0f;
            g_gateEnvelope    = 1.0f;
            g_gateQuietTiming = false;
            env               = 1.0f;
        }

        if (!g_stateMu || xSemaphoreTake(g_stateMu, portMAX_DELAY) != pdTRUE) {
            vTaskDelay(pdMS_TO_TICKS(2));
            continue;
        }
        int n = constrain(settings.pixelCount, 1, MAX_PIXELS);
        int txCount = n;
        if (g_clearTailTo > n) {
            txCount = constrain((int)g_clearTailTo, n, MAX_PIXELS);
            g_clearTailTo = 0;
        }
        if (g_stateMu) xSemaphoreGive(g_stateMu);

        if (!g_progMu || xSemaphoreTake(g_progMu, portMAX_DELAY) != pdTRUE) {
            vTaskDelay(pdMS_TO_TICKS(2));
            continue;
        }
        vm::Program* p = g_program.load(std::memory_order_relaxed);

        static PatternTune cachedTune{};
        static int cachedPreset = -1;
        PatternTune tune{};
        if (p && p->preset >= 0) {
            if (g_stateMu && xSemaphoreTake(g_stateMu, pdMS_TO_TICKS(5)) == pdTRUE) {
                tune = tunes[p->preset];
                cachedTune = tune;
                cachedPreset = p->preset;
                xSemaphoreGive(g_stateMu);
            } else if (cachedPreset == p->preset) {
                tune = cachedTune;
            }
        }

        frame.render(p, tune, n, txCount, dt, env);
        const bool showSun=p && p->sun;
        if (g_progMu) xSemaphoreGive(g_progMu);

        const auto writesBefore=ledFrames;
        if (!g_otaInProgress) showStrip(txCount > n, txCount);
        if (ledFrames!=writesBefore) activeUs+=esp_timer_get_time()-frameStartUs;

        frameCounter++;
        uint32_t afterMs = millis();
        if (afterMs - lastFpsTick >= (unsigned)settings.statsMs) {
            g_fps = (float)frameCounter * 1000.0f / (afterMs - lastFpsTick);
            const uint32_t writes=ledFrames-previousWrites;
            const float activeFps=activeUs?writes*1000000.f/activeUs:0;
            previousWrites=ledFrames;
            activeUs=0;
            if (Serial.availableForWrite() >= 64) {
                Serial.printf("ledFPS=%.1f activeFPS=%.1f pixels=%d bright=%d cap=%d\n",
                              writes*1000.f/(afterMs-lastFpsTick), activeFps,
                              n, settings.brightness, settings.powerCap ? 1 : 0);
                if(showSun) Serial.printf("Bass Sun threshold=%d peak=%d ramp=%d fill=%.2f\n",tune.threshold,tune.peak,tune.ramp,frame.sunPower);
                Serial.printf("cpu=%uMHz heap=%u minHeap=%u uptime=%lus\n",ESP.getCpuFreqMHz(),ESP.getFreeHeap(),ESP.getMinFreeHeap(),(unsigned long)(afterMs/1000));
                Serial.printf("stat: fps=%.1f mad=%.3f rawADC=%d env=%.2f waves=%lu hz=%.0f\n",
                              (float)g_fps, audio::mad(), audio::rawAdc(), env, (unsigned long)cymatic::onsets, showSun?frame.sunHz:cymatic::lastHz);
            }
#ifdef EMBER_C6
            if (settings.micSource == 1 && Serial.availableForWrite() >= 64)
                Serial.printf("I2S blocks=%lu errors=%lu peak L/R=%lu/%lu\n",
                    (unsigned long)audio::blocks, (unsigned long)audio::failures,
                    (unsigned long)audio::leftPeak, (unsigned long)audio::rightPeak);
#endif
            frameCounter = 0;
            lastFpsTick = afterMs;
        }

        // Blocking RMT already yields the CPU during long frames. Carry
        // fractional ticks forward on shorter runs to average 120 Hz.
        static int64_t deadline = 0;
        if (deadline < frameStartUs - 1000) deadline = frameStartUs;
        deadline += 8333;
        const int64_t spare = deadline - esp_timer_get_time();
        if (spare >= 1000) vTaskDelay(pdMS_TO_TICKS(spare / 1000));
        else vTaskDelay(pdMS_TO_TICKS(n >= 400 ? 2 : 1));
    }
}
