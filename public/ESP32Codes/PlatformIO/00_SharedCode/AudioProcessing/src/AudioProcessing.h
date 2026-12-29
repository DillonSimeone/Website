#pragma once

#include <math.h>
#include <stddef.h>
#include <stdint.h>

namespace audioProcessing {

inline float alignedSample(int32_t slot) {
    return static_cast<float>(slot >> 14);
}

struct Levels {
    float rms;
    float peak;
};

template<typename Sample>
inline Levels levels(size_t count, Sample sample) {
    float sum = 0;
    float peak = 0;
    for (size_t i = 0; i < count; ++i) {
        const float value = sample(i);
        sum += value * value;
        const float magnitude = fabsf(value);
        if (magnitude > peak) {
            peak = magnitude;
        }
    }
    return {count ? sqrtf(sum / count) : 0.0f, peak};
}

inline float smooth(float previous, float value, float attack, float release) {
    const float coefficient = value > previous ? attack : release;
    return previous + coefficient * (value - previous);
}

// Slide by the actual read length. Leave history untouched for invalid reads.
template<size_t N>
inline bool appendSlots(float (&history)[N], const int32_t* slots, size_t count) {
    if (!slots || !count || count > N) {
        return false;
    }
    for (size_t i = 0; i < N - count; ++i) {
        history[i] = history[i + count];
    }
    for (size_t i = 0; i < count; ++i) {
        history[N - count + i] = alignedSample(slots[i]);
    }
    return true;
}

template<size_t N>
inline float centerForFft(const float (&samples)[N], float (&real)[N], float (&imag)[N]) {
    float sum = 0;
    for (float sample : samples) {
        sum += sample;
    }
    const float mean = sum / N;
    float deviation = 0;
    for (size_t i = 0; i < N; ++i) {
        real[i] = samples[i] - mean;
        imag[i] = 0;
        deviation += fabsf(real[i]);
    }
    return deviation / N;
}

} // namespace audioProcessing
