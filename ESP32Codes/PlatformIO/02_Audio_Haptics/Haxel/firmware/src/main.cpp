#include "app/Application.h"
#include "app/Boot.h"
#include "app/BootProgress.h"
#include <C3BootReport.h>
#if defined(CONFIG_IDF_TARGET_ESP32C3)
#include "core/RuntimeStore.h"
#ifdef HAXEL_WIFI
#include <QuietPortal.h>
#include <WiFi.h>
#endif

static void checkIdle() {
    using namespace haxel::app;
    bool busy = motorActivity.exchange(false) || gConfig.pendingSave() || !gDriver ||
        gEngine.hasRemoteAudio();
#if HAXEL_FEATURE_AUDIO
    if (gConfig.audioEnabled()) {
        const auto frame = gAudio.latest();
        busy |= frame.valid && (frame.onset || frame.peakDb > -45);
    }
#endif
#ifdef HAXEL_BLU
    busy |= gBle.connected();
#else
    busy |= gWeb.busy() || WiFi.softAPgetStationNum() || rejuvenation::Observer::recent();
#endif
    haxel::core::serviceReboot(busy, gEngine);
}
#endif

// Keep the original construction order and one owner for device-lifetime services.
namespace haxel::app {
Config           gConfig;
core::Engine     gEngine;
core::AudioAnalyzer gAudio;
StatusLed        gStatusLed;
#if HAXEL_FEATURE_KNOBS
core::KnobController gKnobs;
#endif
#if HAXEL_FEATURE_OLED
core::OledDisplay gOled;
#endif
#ifdef HAXEL_WIFI
web::WebServer   gWeb;
web::CaptivePortal gPortal;
#endif
#ifdef HAXEL_BLU
web::BleServer   gBle;
#endif
hal::IHapticDriver* gDriver = nullptr;
} // namespace haxel::app

static bool bootReady = false;

#if defined(CONFIG_IDF_TARGET_ESP32C3)
#include <C3Startup.h>
#endif

void setup() {
#if defined(CONFIG_IDF_TARGET_ESP32C3)
    startupHealth::begin();
#endif
    bootReady = haxel::app::boot();
}

void loop() {
    // The worker tasks own the device once setup returns.
#if defined(CONFIG_IDF_TARGET_ESP32C3)
    startupHealth::service(bootReady && !haxel::app::engineFault.load(std::memory_order_relaxed),
        haxel::app::engineTicks.load(std::memory_order_relaxed));
    if (bootReady) {
        checkIdle();
    }
    const uint32_t nowMs = millis();
    if (c3Boot::due(nowMs)) {
#ifdef HAXEL_BLU
        constexpr auto variant = "haxel-ble";
#else
        constexpr auto variant = "haxel-wifi";
#endif
        if (!bootReady) {
            c3Boot::report(variant, nowMs, 0, "boot-failed");
        } else {
            c3Boot::report(variant, nowMs, haxel::app::engineTicks.load(std::memory_order_relaxed),
                haxel::app::engineFault.load(std::memory_order_relaxed) ? "engine-fault" : "ok");
        }
    }
#endif
    delay(1000);
}
