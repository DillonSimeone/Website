#pragma once
#include <cassert>
#include "SunTrace.h"
#include "Ws2812Dma.h"

using fract8 = uint8_t;
using fract16 = uint16_t;
#define LIB8STATIC_ALWAYS_INLINE static inline
#define LIB8STATIC static
#define FASTLED_SCALE8_FIXED 1
#define SCALE8_C 1
#define SCALE16_C 1
#define SCALE16BY8_C 1
#include <lib8tion/scale8.h>
#include "Rainbow.inc"

// Host model of the IDF 4 RMT item layout. Exercise the actual ISR translator
// with an initial two-block fill followed by half-buffer refills.
#define IRAM_ATTR
struct rmt_item32_t {
    union {
        struct {
            uint32_t high : 15;
            uint32_t level0 : 1;
            uint32_t low : 15;
            uint32_t level1 : 1;
        };
        uint32_t val;
    };
};
#include "Ws2812Symbols.h"

static void checkSymbols(const uint8_t* bytes, size_t length) {
    rmt_item32_t items[96];
    size_t offset = 0;
    while (offset < length) {
        size_t consumed, written;
        const size_t room = offset ? 48 : 96;
        ws2812_rmt_adapter(bytes + offset, items, length - offset, room, &consumed, &written);
        assert(consumed == std::min(room / 8, length - offset));
        assert(written == consumed * 8);
        for (size_t i = 0; i < written; ++i) {
            const auto& pulse = items[i];
            const bool one = bytes[offset + i / 8] & (128u >> (i % 8));
            assert(pulse.high == (one ? 32 : 16));
            assert(pulse.low + pulse.high == 50 && pulse.level0 && !pulse.level1);
        }
        offset += consumed;
    }
}

static void checkDma(const uint8_t* bytes, size_t count) {
    const auto size = pixelDma::frameBytes(count);
    std::vector<uint8_t> output(size + 2, 0xaa);
    uint8_t* data = output.data() + 1;
    pixelDma::encode(bytes, count, data);
    assert(output.front() == 0xaa && output.back() == 0xaa);
    static_assert(pixelDma::clockHz == 2500000, "400 ns per SPI bit");
    static_assert(pixelDma::latchBytes * 8 * 400 >= 300000, "reset interval");
    for (size_t i = 0; i < pixelDma::latchBytes; ++i) {
        assert(data[i] == 0 && data[size - 1 - i] == 0);
    }
    for (size_t i = 0; i < count * 24; ++i) {
        unsigned symbol = 0;
        for (size_t j = 3 * i; j < 3 * i + 3; ++j) {
            unsigned bit = (data[pixelDma::latchBytes + j / 8] >> (7 - j % 8)) & 1;
            symbol = symbol * 2 + bit;
        }
        const bool one = bytes[i / 8] & (128u >> (i % 8));
        assert(symbol == (one ? 6 : 4));
    }
}

static void checkSunPanels(const vm::Program& sun) {
    uint8_t sequence[1200 * 3];
    for (size_t i = 0; i < sizeof(sequence); ++i) {
        sequence[i] = static_cast<uint8_t>(i);
    }
    for (size_t count : {1, 64, 320, 455, 456, 1199, 1200}) {
        checkDma(sequence, count);
    }
    convertRainbow = true;
    fill_solid(leds, 320, CRGB::Black);
    FrameState state;
    RenderTune tune;
    tune.threshold = 1000;
    audio::snap = {};
    SunTrace trace;
    uint8_t bytes[320 * 3];
    for (int f = 0; f < 1200; ++f) {
        // Alternating quiet, threshold, clipped bursts and shifting spectral peaks.
        const float levels[] = {0, 999, 1000, 1001, 3200, 7000, 30000, 0};
        audio::snap.mad = levels[(f / 30) % 8];
        audio::snap.magnitudes[0] = 1;
        audio::snap.hz[0] = 62.5f * (1 << ((f / 80) % 7));
        state.render(&sun, tune, 320, 320, .016f, 1.f);
        const int brightness = f % 2 ? 255 : 24;
        packPixels(leds, bytes, 320, brightness, true, false);
        trace.inspect(bytes, 320);
        unsigned sum = 0;
        for (int i = 0; i < 320; ++i) {
            const uint8_t* pixel = bytes + 3 * i;
            assert(!memcmp(pixel, bytes + 3 * (i ^ 7), 3));
            assert(!memcmp(pixel, bytes + 3 * (i ^ 56), 3));
            assert(pixel[0] <= (leds[i].g * brightness >> 8));
            sum += pixel[0] + pixel[1] + pixel[2];
        }
        assert(sum <= 9000);
        checkSymbols(bytes, sizeof(bytes));
        checkDma(bytes, 320);
    }
    assert(trace.frames == 1200 && trace.peakGreen && !trace.mismatchedFrames);
    fprintf(stderr, "Bass Sun: %u capped frames, 5 x 64 pixels, peak G %u, zero panel mismatches\n",
            trace.frames, trace.peakGreen);
    bytes[3 * 65] = 255;
    trace.inspect(bytes, 320);
    assert(trace.mismatchedFrames == 1 && trace.peakGreen == 255);
    // High-gain, high-contrast preset. Observe the peak as a disk opens and closes.
    tune.speed = 53;
    tune.gain = 250;
    tune.saturation = 131;
    tune.hue = 360;
    tune.contrast = 250;
    tune.trail = 96;
    tune.transition = 94;
    tune.threshold = 1019;
    tune.peak = 4550;
    tune.ramp = 0;
    state = {};
    trace = {};
    fill_solid(leds, 320, CRGB::Black);
    unsigned litAtPeak = 0;
    SunTrace dim;
    for (int f = 0; f < 1500; ++f) {
        audio::snap.mad = f % 150 < 70 ? 4550 : 0;
        audio::snap.hz[0] = 312.5f + 62.5f * (f / 300);
        state.render(&sun, tune, 320, 320, .014f, 1.f);
        packPixels(leds, bytes, 320, 255, true, false);
        unsigned previous = trace.peakGreen;
        trace.inspect(bytes, 320);
        checkDma(bytes, 320);
        if (trace.peakGreen > previous) {
            litAtPeak = 0;
            for (int i = 0; i < 64; ++i) {
                litAtPeak += bytes[3 * i] > 127;
            }
        }
        packPixels(leds, bytes, 320, 10, f % 2 == 0, false);
        dim.inspect(bytes, 320);
        checkDma(bytes, 320);
    }
    assert(!trace.mismatchedFrames && !dim.mismatchedFrames);
    assert(dim.peakGreen > 0 && dim.peakGreen <= 9);
    fprintf(stderr, "SPI DMA: 320 pixels, brightness 10, peak G %u, all encoded bits matched\n", dim.peakGreen);
    fprintf(stderr, "High contrast peak G %u, %u bright green pixels per panel\n", trace.peakGreen, litAtPeak);
}
