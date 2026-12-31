#pragma once
#include "../core/Pattern.h"
#include <math.h>
#include <cstring>

namespace haxel::patterns::builtin {
using namespace haxel::core;

inline float clamp01(float v) { return v < 0 ? 0 : (v > 1 ? 1 : v); }

inline float clampToMeta(const PatternMeta& meta, const char* id, float v) {
    if (!id) return v;
    for (uint8_t i = 0; i < meta.paramCount; ++i) {
        if (!strcmp(meta.params[i].id, id)) {
            if (!isfinite(v)) return meta.params[i].defaultV;
            if (v < meta.params[i].minV) return meta.params[i].minV;
            if (v > meta.params[i].maxV) return meta.params[i].maxV;
            return v;
        }
    }
    return v;
}

class IntensityPattern : public IPattern {
protected:
    float intensity_;

    explicit IntensityPattern(float intensity) : intensity_(intensity) {}

public:
    bool setParam(const char* id, float value) override {
        if (!id || strcmp(id, "intensity")) {
            return false;
        }
        intensity_ = clampToMeta(meta(), id, value);
        return true;
    }
};

class PeriodicPattern : public IntensityPattern {
protected:
    float period_;

    PeriodicPattern(float period, float intensity)
        : IntensityPattern(intensity), period_(period) {}

public:
    bool setParam(const char* id, float value) override {
        if (id && !strcmp(id, "period_ms")) {
            period_ = clampToMeta(meta(), id, value);
            return true;
        }
        return IntensityPattern::setParam(id, value);
    }
};

} // namespace haxel::patterns::builtin
