#include "Application.h"
#include "Cadence.h"
#include "BootProgress.h"
#include <esp_task_wdt.h>
#include "../web/StateApi.h"
#include "../core/LedController.h"
#include "../core/RuntimeStore.h"

namespace haxel::app {

#if CONFIG_FREERTOS_UNICORE || defined(CONFIG_IDF_TARGET_ESP32C3) || defined(CONFIG_IDF_TARGET_ESP32C6) || defined(CONFIG_IDF_TARGET_ESP32H2)
  #define HB_CORE_RT   0
  #define HB_CORE_NET  0
#else
  #define HB_CORE_RT   1
  #define HB_CORE_NET  0
#endif

namespace {
TaskHandle_t hEngine = nullptr;
#if HAXEL_FEATURE_AUDIO
TaskHandle_t hAudio  = nullptr;
#endif
TaskHandle_t hHouse  = nullptr;
#if HAXEL_FEATURE_LED
TaskHandle_t hLed    = nullptr;
#endif

#if HAXEL_FEATURE_LED
void ledTask(void*) {
    const TickType_t period = pdMS_TO_TICKS(Cadence::ledMs); // ~30 Hz
    TickType_t last = xTaskGetTickCount();
    for (;;) {
        core::LedController::instance().tick();
        vTaskDelayUntil(&last, period);
    }
}
#endif

void engineTask(void*) {
    const TickType_t period = pdMS_TO_TICKS(Cadence::engineMs); // 250 Hz
    TickType_t last = xTaskGetTickCount();
    for (;;) {
        gEngine.tick();
#if defined(CONFIG_IDF_TARGET_ESP32C3)
        static uint32_t ticks = 0;
        if (gEngine.state() != core::EngineState::IDLE) {
            motorActivity.store(true);
        }
        engineFault.store(gEngine.state() == core::EngineState::FAULT, std::memory_order_relaxed);
        engineTicks.store(++ticks, std::memory_order_relaxed);
#endif
#if HAXEL_FEATURE_OLED
        gOled.sample();
#endif
        vTaskDelayUntil(&last, period);
    }
}

#if HAXEL_FEATURE_AUDIO
void audioTask(void*) {
    for (;;) {
        gAudio.processOneFrame();
    }
}
#endif

void housekeepingTask(void*) {
    const TickType_t period = pdMS_TO_TICKS(Cadence::houseMs); // 50 Hz for responsive mesh + BLE/HTTP
    TickType_t last = xTaskGetTickCount();
    Cadence cadence;
    esp_task_wdt_add(NULL);

    for (;;) {
        esp_task_wdt_reset();
        if (web::isDeferredRebootDue()) {
            gConfig.save();
            core::flushRuntimeNow();
            ESP.restart();
        }
        pumpTransport();
        const auto due = cadence.advance();
        if (due.controls) {
            gStatusLed.tick();
#if HAXEL_FEATURE_KNOBS
            gKnobs.tick();
#endif
#if HAXEL_FEATURE_OLED
            if (due.displayAndBroadcast) {
                gOled.tick();
            }
#endif
            gConfig.flushIfDirty();
            core::flushRuntimeIfDirty();

            const int stopPin = gConfig.eStopPin();
            if (stopPin >= 0 && cadence.stopEdge(digitalRead(stopPin) == LOW)) {
                gEngine.requestEStop();
                log_w("E-stop GPIO %d asserted", stopPin);
            }
#ifdef HAXEL_WIFI
            serviceRadio(due.radioPower);
#endif
            if (due.displayAndBroadcast) {
                broadcastState();
            }
        }
        vTaskDelayUntil(&last, period);
    }
}
} // namespace

void startTasks() {
    if (gConfig.eStopPin() >= 0) {
        pinMode(gConfig.eStopPin(), INPUT_PULLUP);
    }
    constexpr UBaseType_t kEnginePrio = (HB_CORE_RT == HB_CORE_NET) ? 3 : 5;
#if HAXEL_FEATURE_AUDIO
    constexpr UBaseType_t kAudioPrio  = (HB_CORE_RT == HB_CORE_NET) ? 3 : 4;
#endif
    xTaskCreatePinnedToCore(engineTask, "engine", 4096, nullptr, kEnginePrio, &hEngine, HB_CORE_RT);
#if HAXEL_FEATURE_AUDIO
    if (gConfig.audioEnabled()) {
        xTaskCreatePinnedToCore(audioTask, "audio", 6144, nullptr, kAudioPrio, &hAudio, HB_CORE_RT);
    }
#endif
    xTaskCreatePinnedToCore(housekeepingTask, "house", 6144, nullptr, 2, &hHouse, HB_CORE_NET);

#if HAXEL_FEATURE_LED
    if (gConfig.ledEnabled()) {
        if (core::LedController::instance().begin(&gConfig, &gEngine)) {
            xTaskCreatePinnedToCore(ledTask, "leds", 4096, nullptr, 2, &hLed, HB_CORE_NET);
            log_i("FastLED Controller started successfully");
        }
    }
#else
    if (gConfig.ledEnabled()) {
        log_w("LEDs enabled in config but this build has HAXEL_FEATURE_LED=0");
    }
#endif

    log_i("Boot complete; features LED=%d AUDIO=%d KNOBS=%d OLED=%d MESH=%d meshRole=%d",
          HAXEL_FEATURE_LED, HAXEL_FEATURE_AUDIO, HAXEL_FEATURE_KNOBS, HAXEL_FEATURE_OLED,
          HAXEL_FEATURE_MESH, (int)gConfig.meshRole());
}

} // namespace haxel::app
