#pragma once
#include "Bytecode.h"

namespace vm {

static inline float fastSin01(float v) {
    if (!std::isfinite(v)) return 0.0f;
    // Wrap into [0, 1) first so |v| >= 32768 never saturates int32_t on RISC-V.
    v -= floorf(v);
    uint16_t u = (uint16_t)(v * 65536.0f);
    return sin16(u) * (1.0f / 32768.0f);
}

static inline float perlin1D_f(float x) {
    if (!std::isfinite(x)) return 0.0f;
    // inoise8 maps uint16_t -> 0..255.
    uint16_t u = (uint16_t)((int32_t)fmodf(x * 256.0f, 65536.0f) & 0xFFFF);
    return inoise8(u) * (1.0f / 255.0f);
}

static inline float perlin2D_f(float x, float y) {
    if (!std::isfinite(x) || !std::isfinite(y)) return 0.0f;
    uint16_t ux = (uint16_t)((int32_t)fmodf(x * 256.0f, 65536.0f) & 0xFFFF);
    uint16_t uy = (uint16_t)((int32_t)fmodf(y * 256.0f, 65536.0f) & 0xFFFF);
    return inoise8(ux, uy) * (1.0f / 255.0f);
}
// Forwards into the audio module. Each is a cheap read of a published value
// updated by the AudioTask. They return 0 when the mic is off.
} // namespace vm
namespace audio {
    float vu();
    float peak();
    float pitch();
    float beat();
    float mad();
    float band(int n);   // n clamped to 0..7
}
namespace vm {

static inline float callFn(uint8_t id, const float* a, float timeSeconds) {
    switch (id) {
        case FN_SIN:        return sinf(a[0]);
        case FN_COS:        return cosf(a[0]);
        case FN_TAN:        return tanf(a[0]);
        case FN_ABS:        return fabsf(a[0]);
        case FN_SQRT:       return sqrtf(fabsf(a[0]));
        case FN_POW:        return powf(a[0], a[1]);
        case FN_FLOOR:      return floorf(a[0]);
        case FN_CEIL:       return ceilf(a[0]);
        case FN_ROUND:      return roundf(a[0]);
        case FN_FRAC:       return a[0] - floorf(a[0]);
        case FN_MIN:        return a[0] < a[1] ? a[0] : a[1];
        case FN_MAX:        return a[0] > a[1] ? a[0] : a[1];
        case FN_CLAMP: {
            float x = a[0], lo = a[1], hi = a[2];
            return x < lo ? lo : (x > hi ? hi : x);
        }
        case FN_MIX:        return a[0] + (a[1] - a[0]) * a[2];
        case FN_STEP:       return a[1] < a[0] ? 0.0f : 1.0f;
        case FN_SMOOTHSTEP: {
            float denom = a[1] - a[0];
            if (fabsf(denom) < 1e-9f) return a[2] >= a[0] ? 1.0f : 0.0f;
            float t = (a[2] - a[0]) / denom;
            if (t < 0) t = 0; else if (t > 1) t = 1;
            return t * t * (3.0f - 2.0f * t);
        }
        case FN_WAVE: {
            float w = (fastSin01(a[0]) + 1.0f) * 0.5f;
            return w < 0.0f ? 0.0f : (w > 1.0f ? 1.0f : w);
        }
        case FN_TRIANGLE: {
            float f = a[0] - floorf(a[0]);
            return f < 0.5f ? f * 2.0f : 2.0f - f * 2.0f;
        }
        case FN_SQUARE: {
            float f = a[0] - floorf(a[0]);
            return f < a[1] ? 1.0f : 0.0f;
        }
        case FN_TIME: {
            // a[0] is the period in seconds; returns t/period wrapped to [0,1).
            float s = a[0];
            if (s <= 0) return 0;
            float r = timeSeconds / s;
            return r - floorf(r);
        }
        case FN_PERLIN1D:   return perlin1D_f(a[0]);
        case FN_PERLIN2D:   return perlin2D_f(a[0], a[1]);
        case FN_RANDOM:     return (float)random(0, 10000) / 10000.0f;
        case FN_HASH: {
            if (!std::isfinite(a[0])) return 0.0f;
            // Cheap 32-bit hash for stable per-pixel randomness (floor matches JS).
            double scaled = floor((double)a[0] * 1000.0);
            int32_t xi = (int32_t)fmod(scaled, 4294967296.0);
            uint32_t x = (uint32_t)xi;
            x ^= x >> 16; x *= 0x7feb352d;
            x ^= x >> 15; x *= 0x846ca68b;
            x ^= x >> 16;
            return (x & 0xFFFFFF) * (1.0f / 16777216.0f);
        }
        case FN_VU:     return audio::vu();
        case FN_PEAK:   return audio::peak();
        case FN_PITCH:  return audio::pitch();
        case FN_BEAT:   return audio::beat();
        case FN_BAND:   return audio::band((int)a[0]);
        case FN_BASS:   return (audio::band(0) + audio::band(1)) * 0.5f;
        case FN_MID:    return (audio::band(3) + audio::band(4)) * 0.5f;
        case FN_TREBLE: return (audio::band(6) + audio::band(7)) * 0.5f;
        case FN_MOTION: return 0.0f; // ESP-NOW removed; slot kept so old patterns still compile
        case FN_GATE:
        case FN_FADE:   return settings.audioGateEnabled ? (float)g_gateEnvelope : 1.0f;
        case FN_MAD:    return audio::mad() / 30000.0f;
    }
    return 0.0f;
}

} // namespace vm
