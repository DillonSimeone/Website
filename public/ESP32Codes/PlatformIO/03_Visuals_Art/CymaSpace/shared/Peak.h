#pragma once
#include <stdint.h>

namespace starAudio {
constexpr int sampleRateHz = 10000;
constexpr int sampleCount = 512;

struct Peak {
    int frequencyHz;
    double magnitude;
};

inline Peak findPeak(const double* bins) {
    Peak peak = {};
    for (int i = 0; i < sampleCount / 2; ++i) {
        if (bins[i] > peak.magnitude) {
            // Keep the prototypes' integer bin spacing and first-bin tie break.
            peak.frequencyHz = i * (sampleRateHz / sampleCount);
            peak.magnitude = bins[i];
        }
    }
    return peak;
}

struct Color {
    int hue;
    int brightness;
};

inline Color classicColor(Peak peak) {
    const float amplitude = peak.magnitude / 6000.0;
    return {peak.frequencyHz * 255 / 5000, static_cast<int>(amplitude) * 255};
}

inline Color washColor(Peak peak) {
    const float amplitude = peak.magnitude / 10000.0;
    const int percent = amplitude >= 1 ? 100 : static_cast<int>(amplitude * 100);
    return {peak.frequencyHz * 255 / 2500, percent * 255 / 100};
}

inline Color trailColor(Peak peak) {
    const int hz = peak.frequencyHz > 1000 ? 1000 : peak.frequencyHz;
    const float amplitude = peak.magnitude;
    const int level = amplitude >= 4000000 ? 4000000 : static_cast<int>(amplitude);
    return {hz * 255 / 1000, level * 255 / 4000000};
}

inline bool spawnTrail(Peak peak, Color color) {
    return color.brightness > 30 && peak.frequencyHz >= 50;
}
}
