#pragma once
#include <stdint.h>

struct Config {
    float micGain = 1.5f;
    float motorLevelGate = 830.0f;
    float motorLevelHigh = 1500.0f;
    int motorDutyStart = 40;
    int motorDutyMax = 220;
    float motorSmooth = 0.4f;
    float motorCurve = 1.0f;
    bool useBandSplitter = false;

    float bassFreqMax = 250.0f;
    float trebleFreqMin = 2000.0f;

    float transientThreshold = 2.5f;
    int patternDurationMs = 150;

    uint8_t bassMode = 1;
    uint8_t bassPattern = 0;

    uint8_t midMode = 3;
    uint8_t midPattern = 0;

    uint8_t trebleMode = 2;
    uint8_t treblePattern = 0;

    uint8_t transientMode = 3;
    uint8_t transientPattern = 1;
    bool forceForward = true;
};

void loadConfig(Config& config);
bool saveConfig(const Config& config);
