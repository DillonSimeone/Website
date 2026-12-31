#pragma once
#include <stddef.h>
#include <stdint.h>
#include <string.h>

namespace pixelDma {
// 2.5 MHz MOSI only. Each input bit expands to 100 or 110. A low
// interval at each end keeps the first high pulse away from transaction setup.
constexpr int clockHz = 2500000;
constexpr size_t latchBytes = 96; // 307.2 us
constexpr size_t frameBytes(size_t pixels) {
    return 2 * latchBytes + pixels * 9;
}

inline void encode(const uint8_t* grb, size_t pixels, uint8_t* out) {
    memset(out, 0, latchBytes);
    out += latchBytes;
    for (size_t i = 0; i < pixels * 3; ++i) {
        uint32_t bits = 0;
        for (uint8_t mask = 128; mask; mask >>= 1) {
            bits = (bits << 3) | ((grb[i] & mask) ? 6u : 4u);
        }
        *out++ = bits >> 16;
        *out++ = bits >> 8;
        *out++ = bits;
    }
    memset(out, 0, latchBytes);
}
}
