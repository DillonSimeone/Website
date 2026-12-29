#pragma once

#include "LeaderConfig.h"
#include <math.h>
#include <stdlib.h>
#include <type_traits>

// Keep the existing portal and Preferences keys independent.
template<typename T>
struct Setting {
    const char* key;
    const char* storageKey;
    T Config::*member;
    T low;
    T high;

    T bounded(T value) const {
        if (!isfinite(static_cast<float>(value))) {
            return Config{}.*member;
        }
        return value < low ? low : (value > high ? high : value);
    }

    bool parse(Config& config, const char* text) const {
        char* end = nullptr;
        const float value = strtof(text, &end);
        if (text == end || *end || !isfinite(value) || value < low || value > high) {
            return false;
        }
        if (std::is_integral<T>::value && value != static_cast<int>(value)) {
            return false;
        }
        config.*member = static_cast<T>(value);
        return true;
    }
};

constexpr Setting<float> floatFields[] = {
    {"mg", "mg", &Config::micGain, 0.1f, 5},
    {"gt", "gt", &Config::motorLevelGate, 50, 3000},
    {"sm", "sm", &Config::motorSmooth, 0.05f, 1},
    {"mc", "mc", &Config::motorCurve, 0.25f, 2},
    {"tt", "tth", &Config::transientThreshold, 1.5f, 5}
};
constexpr Setting<int> intFields[] = {
    {"mi", "mi", &Config::motorDutyMax, 100, 255},
    {"td", "pdm", &Config::patternDurationMs, 50, 500}
};
constexpr Setting<uint8_t> byteFields[] = {
    {"bm", "bm", &Config::bassMode, 0, 3},
    {"bp", "bp", &Config::bassPattern, 0, 123},
    {"mm", "mm", &Config::midMode, 0, 3},
    {"mp", "mp", &Config::midPattern, 0, 123},
    {"tm", "tm", &Config::trebleMode, 0, 3},
    {"tp", "tp", &Config::treblePattern, 0, 123},
    {"trm", "trm", &Config::transientMode, 0, 3},
    {"trp", "trp", &Config::transientPattern, 0, 123}
};
constexpr Setting<bool> boolFields[] = {
    {"mlogic", "mlogic", &Config::useBandSplitter, false, true},
    {"ffwd", "ffwd", &Config::forceForward, false, true}
};
