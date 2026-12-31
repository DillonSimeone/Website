#include <FieldTrace.h>
#include "Application.h"
#include <esp_idf_version.h>
#include <esp_system.h>
#include <esp_task_wdt.h>
#include <LittleFS.h>
#include "../patterns/Patterns.h"
#include "../core/RuntimeStore.h"
#include <cstring>

namespace haxel::app {

static bool isPinUsedInConfig(const Config& cfg, int8_t pin) {
    if (pin < 0) return false;
    const auto dc = cfg.driverConfig();
    for (int i = 0; i < 8; ++i) {
        if (dc.pins[i] == pin) return true;
    }
    if (cfg.driverKind() == hal::DriverKind::DRV2605L && (dc.sda == pin || dc.scl == pin)) return true;
    if (cfg.ledEnabled() && cfg.ledConfig().pin == pin) return true;
    if (cfg.oledEnabled()) {
        const auto oc = cfg.oledConfig();
        if (oc.sda == pin || oc.scl == pin) return true;
    }
    if (cfg.audioEnabled()) {
        const auto ac = cfg.audioConfig();
        if (ac.adcPin == pin || ac.i2sBclk == pin || ac.i2sWs == pin || ac.i2sSd == pin) return true;
    }
    for (size_t i = 0; i < cfg.knobCount(); ++i) {
        const auto k = cfg.knob(i);
        if (k.enabled && k.pin == pin) return true;
    }
    if (cfg.eStopPin() == pin) return true;
    return false;
}

static void restorePlayback() {
    if (gDriver) {
        core::StagedState boot;
        boot.on = true;
        boot.intensity = 0.6f;
        boot.speed = 1.0f;
        boot.channelCount = gDriver->channelCount();
        for (uint8_t i = 0; i < boot.channelCount && i < 8; ++i) {
            boot.channels[i].on = gConfig.channelEnabled(i);
            boot.channels[i].intensity = 1.0f;
        }
        boot.startupFloor = 0.35f;

        core::RuntimeSnapshot rt;
        bool resumed = false;
#if defined(CONFIG_IDF_TARGET_ESP32C3)
        resumed = core::resumeIdle(rt);
#endif
        if (resumed || core::loadRuntime(rt)) {
            boot.on = rt.on;
            boot.mute = rt.mute;
            boot.intensity = rt.intensity;
            boot.speed = rt.speed;
            boot.freq = rt.freq;
            boot.startupFloor = rt.startupFloor;
            boot.audioReactive = rt.audioReactive;
            boot.numBins = rt.numBins;
            for (int i = 0; i < 4; ++i) boot.dividers[i] = rt.dividers[i];
            for (int i = 0; i < 5; ++i) {
                strncpy(boot.binPatterns[i], rt.binPatterns[i], sizeof(boot.binPatterns[i]) - 1);
                boot.binPatterns[i][sizeof(boot.binPatterns[i]) - 1] = '\0';
            }
            boot.pattern = core::PatternRegistry::instance().find(rt.patternId);
        } else {
            // Missing runtime uses first-boot autoplay. Rejected runtime stays off.
            boot.on = rt.on;
        }
        if (!boot.pattern) {
            boot.pattern = core::PatternRegistry::instance().find("Heartbeat");
        }
        if (!boot.pattern) {
            boot.pattern = core::PatternRegistry::instance().at(0);
        }
        log_i("Boot pattern: %s on=%d", boot.pattern ? boot.pattern->id() : "(none)", (int)boot.on);
        gEngine.stageState(boot);
        if (!resumed) {
            core::markRuntimeDirty(boot);
        }
    }
}

static void beginPeripherals() {
    if (gConfig.audioEnabled()) {
#if HAXEL_FEATURE_AUDIO
        gAudio.begin(gConfig.audioConfig());
        gEngine.attachAudio(&gAudio);
#else
        log_w("Audio enabled in config but this build has HAXEL_FEATURE_AUDIO=0");
#endif
    }

#if HAXEL_FEATURE_KNOBS
    if (gKnobs.begin(&gConfig, &gEngine, gConfig.audioEnabled() ? &gAudio : nullptr)) {
        log_i("KnobController active");
    }
#endif
#if HAXEL_FEATURE_OLED
    if (gOled.begin(&gConfig, &gEngine)) {
        log_i("OLED display active");
    }
#endif

    // Onboard status LED (C3/C6 FireBeetle: GPIO8, Classic/S3: GPIO2/GPIO8), LEDC channel 5.
    const int8_t statusPin =
#ifdef HAXEL_DEFAULT_STATUS_LED_PIN
        HAXEL_DEFAULT_STATUS_LED_PIN;
#elif defined(HAXEL_TARGET_C3) || defined(HAXEL_TARGET_C6)
        8;
#else
        2;
#endif
    if (!isPinUsedInConfig(gConfig, statusPin)) {
        gStatusLed.begin(statusPin, 5);
        gStatusLed.attachEngine(&gEngine);
    } else {
        log_w("Skipping onboard StatusLed on GPIO %d (conflicts with configured pin)", (int)statusPin);
    }
}

void beginSystem() {
    C3_TRACE(Serial.begin(115200));
#if ARDUINO_USB_CDC_ON_BOOT
    C3_TRACE(Serial.setTxTimeoutMs(0)); // Never block when running on a USB wall adapter
#endif
    {
        esp_reset_reason_t reason = esp_reset_reason();
        log_i("Haxel %s, booting (reset=%d)", kVersion, (int)reason);
        if (reason == ESP_RST_TASK_WDT || reason == ESP_RST_WDT) {
            log_w("Previous boot reset was caused by Watchdog Timer!");
        }
    }
#if ESP_IDF_VERSION >= ESP_IDF_VERSION_VAL(5, 0, 0)
    {
        esp_task_wdt_config_t twdtCfg = {};
        twdtCfg.timeout_ms = 5000;
        twdtCfg.idle_core_mask = 0;
        twdtCfg.trigger_panic = true;
        if (esp_task_wdt_init(&twdtCfg) == ESP_ERR_INVALID_STATE) {
            esp_task_wdt_reconfigure(&twdtCfg);
        }
    }
#else
    esp_task_wdt_init(5, true);
#endif
    log_i("Haxel %s, booting", kVersion);

}

void beginHardware() {
    C3_TRACE(Serial.printf("\n[DEBUG] Loaded Config SSID: '%s' (pass %s)\n\n",
                  gConfig.staSsid().c_str(),
                  gConfig.staPass().isEmpty() ? "empty" : "set"));

    C3_TRACE(Serial.printf("[DEBUG] Driver kind=%d pin0=%d LED enabled=%d pin=%d\n",
                  (int)gConfig.driverKind(),
                  (int)gConfig.driverConfig().pins[0],
                  (int)gConfig.ledEnabled(),
                  (int)gConfig.ledConfig().pin));

    if (!gEngine.begin()) {
        log_e("Engine begin failed (cmd queue alloc)");
    }

    gDriver = hal::DriverFactory::create(gConfig.driverKind());
    if (gDriver && gDriver->begin(gConfig.driverConfig())) {
        gEngine.attachDriver(gDriver);
        log_i("Driver %s initialized (%u channels)", gDriver->name(), gDriver->channelCount());
    } else {
        log_e("Driver init failed, engine will stay IDLE; configure via portal.");
        // DriverFactory owns the pointer, do not delete here.
        gDriver = nullptr;
        gEngine.attachDriver(nullptr);
        gEngine.raiseFault("driver_init");
    }

    patterns::registerAll(core::PatternRegistry::instance());
    patterns::loadCustomPatterns(core::PatternRegistry::instance());
    restorePlayback();
    beginPeripherals();
}
} // namespace haxel::app
