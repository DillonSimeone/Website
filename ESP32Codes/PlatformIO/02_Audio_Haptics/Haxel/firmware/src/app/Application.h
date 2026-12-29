#pragma once
#include <Arduino.h>
#include "Haxel.h"
#include "../core/Engine.h"
#include "../core/Config.h"
#include "../core/AudioAnalyzer.h"
#include "../core/PatternRegistry.h"
#include "../core/StatusLed.h"
#include "../hal/DriverFactory.h"
#ifdef HAXEL_WIFI
#include "../web/WebServer.h"
#include "../web/CaptivePortal.h"
#endif
#ifdef HAXEL_BLU
#include "../web/BleServer.h"
#endif
#if HAXEL_FEATURE_KNOBS
#include "../core/KnobController.h"
#endif
#if HAXEL_FEATURE_OLED
#include "../core/OledDisplay.h"
#endif

namespace haxel::app {

extern Config           gConfig;
extern core::Engine     gEngine;
extern core::AudioAnalyzer gAudio;
extern StatusLed        gStatusLed;
#if HAXEL_FEATURE_KNOBS
extern core::KnobController gKnobs;
#endif
#if HAXEL_FEATURE_OLED
extern core::OledDisplay gOled;
#endif
#ifdef HAXEL_WIFI
extern web::WebServer   gWeb;
extern web::CaptivePortal gPortal;
#endif
#ifdef HAXEL_BLU
extern web::BleServer   gBle;
#endif
extern hal::IHapticDriver* gDriver;

void beginSystem();
void beginHardware();
void beginTransport();
void pumpTransport();
void serviceRadio(bool checkPower);
void broadcastState();
void startTasks();

} // namespace haxel::app
