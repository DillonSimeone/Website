#include "app/Application.h"
#include "app/Boot.h"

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

void setup() {
    haxel::app::boot();
}

void loop() {
    // The worker tasks own the device once setup returns.
    delay(1000);
}
