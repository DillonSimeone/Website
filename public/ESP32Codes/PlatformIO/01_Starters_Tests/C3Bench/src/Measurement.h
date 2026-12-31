#pragma once
#include <cmath>
#include <cstdint>

namespace bench {
constexpr uint32_t periodUs = 250;
constexpr unsigned samples = 800;

// Goertzel at integer bins of the 200 ms window. DC cancels at both bins.
struct Bin {
    float coefficient;
    float previous = 0;
    float older = 0;

    explicit Bin(float hz) : coefficient(2 * cosf(6.28318530718f * hz * periodUs / 1000000)) {}

    void add(float value) {
        const float next = value + coefficient * previous - older;
        older = previous;
        previous = next;
    }

    float amplitude() const {
        const float power = previous * previous + older * older - coefficient * previous * older;
        return 2 * sqrtf(fmaxf(power, 0)) / samples;
    }
};

struct Window {
    Bin low{700};
    Bin high{1200};
    unsigned minimum = 4095;
    unsigned maximum = 0;
    unsigned clipped = 0;
    unsigned late = 0;
    uint32_t sum = 0;
    uint64_t squares = 0;

    void add(unsigned raw, unsigned lateUs) {
        if (lateUs > periodUs / 2) {
            ++late;
        }
        if (raw < minimum) {
            minimum = raw;
        }
        if (raw > maximum) {
            maximum = raw;
        }
        if (raw <= 4 || raw >= 4091) {
            ++clipped;
        }
        sum += raw;
        squares += raw * raw;
        low.add(int(raw) - 2048);
        high.add(int(raw) - 2048);
    }

    float rms() const {
        const float mean = float(sum) / samples;
        return sqrtf(fmaxf(float(squares) / samples - mean * mean, 0));
    }
};
} // namespace bench
