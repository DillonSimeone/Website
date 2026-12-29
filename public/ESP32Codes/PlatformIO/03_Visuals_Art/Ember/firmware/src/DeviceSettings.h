#pragma once
#include "BoardContract.h"
// ─── Settings ────────────────────────────────────────────────────────────────
//
// MicSource values:
//   0 = off (no audio, saves CPU)
//   1 = INMP441 (I2S, digital, 24-bit MEMS)
//   2 = MAX4466 (analog, ADC1 channel, GPIO 0–4 only on ESP32-C3)
//
static bool validPin(int p) {
#ifdef EMBER_C6
    constexpr unsigned mask = boardContract::pinMaskC6;
#else
    constexpr unsigned mask = boardContract::pinMaskC3;
#endif
    return p >= 0 && p < 32 && (mask & (1u << p));
}

struct Settings {
    int mirrorA = -1, mirrorB = -1, micSel = -1;
    int   pixelPin    = boardContract::pinDefault;
#ifdef EMBER_AUDIO
    int   pixelCount  = boardContract::audioCountDefault;
#else
    int   pixelCount  = boardContract::countDefault;
#endif
    int cpuMHz=160, statsMs=1000;
    int   brightness  = boardContract::brightnessDefault;
#ifdef EMBER_AUDIO
    char  hostname[32] = "";
#else
    char  hostname[32] = "ember";
#endif
    char  wifiSSID[64] = "";
    char  wifiPass[64] = "";
    char  apSSID[64]   = "";

    // Audio
#ifdef EMBER_AUDIO
    int   micSource   = 2;          // Default MAX4466 on audio build
#else
    int   micSource   = 0;          // 0=off, 1=INMP441, 2=MAX4466
#endif
    int   micBCLK     = 6;          // INMP441 SCK
    int   micWS       = 7;          // INMP441 WS  (LRCK)
    int   micData     = 2;          // INMP441 SD (avoid collision with LED GPIO 5)
    int   micADCPin   = 3;          // MAX4466 OUT → ADC1_CHx (must be GPIO 0-4)
    int   micGndPin   = 4;          // Soft ground for MAX4466 (driven LOW when >= 0)
    int ringSpeed = 47;
    int speedBoost = 180;
    int ringWidth = 100;
    int ringGap = 720;
    int ringFade = 35;
    int ringRange = 6000;
    int rippleThreshold = 1250;
    bool volumeBrightness = true;
    float micGain     = 1.5f;       // Output multiplier on level/bands/MAD
    float micSmoothing= 0.6f;       // EMA factor (0=no smoothing, 0.95=very smooth)

    // Audio Gate & Ambient Showcase
#ifdef EMBER_AUDIO
    bool  audioGateEnabled = true;
    int   gateThreshold    = 2500;  // Trigger threshold X in MAD units (200..30000)
#else
    bool  audioGateEnabled = false;
    int   gateThreshold    = 2500;
#endif
    bool  autoCycle        = true;  // Curated ambient showcase cycling
    bool wifiEnabled = true, portalEnabled = true, captive = true;
    bool localControl = false;
    bool powerCap = true;
    int   cycleSeconds     = boardContract::cycleSecDefault;     // Configurable showcase interval
} settings;
