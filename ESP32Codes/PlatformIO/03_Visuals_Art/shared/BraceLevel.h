#pragma once
#include <stdint.h>

namespace brace {
inline int intensity(int16_t sample, int threshold) {
    const int magnitude = sample < 0 ? -static_cast<int>(sample) : sample;
    if (magnitude <= threshold) {
        return 0;
    }
    if (magnitude >= 1000) {
        return 255;
    }
    return (magnitude - threshold) * 255 / (1000 - threshold);
}
}
