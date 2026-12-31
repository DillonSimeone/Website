// Host inputs for the firmware's analysis, VM and pixel loop.
#include <algorithm>
#include <atomic>
#include <cstdio>
#include <cstdlib>
#include <fstream>
#include <string>
#include <vector>
#include "AudioAnalysis.h"

using std::min;
using std::max;
using String = std::string;
String operator+(String text, uint8_t value) {
    return text + std::to_string(value);
}
#ifndef M_PI
#define M_PI 3.14159265358979323846
#endif

struct {
    bool audioGateEnabled = false;
    bool volumeBrightness = true;
    int micSource = 1;
    int ringWidth = 100;
    int ringSpeed = 47;
    int speedBoost = 180;
    int ringGap = 720;
    int ringRange = 6000;
    int ringFade = 35;
    int rippleThreshold = 1250;
} settings;
float g_gateEnvelope = 1;
int16_t sin16(uint16_t) { std::abort(); }
uint8_t inoise8(uint16_t, uint16_t = 0) { std::abort(); }
long random(long, long) { std::abort(); }

namespace audio {
    Snap snap;
    void getSnap(Snap& dst) { dst = snap; }
    float vu() { return snap.vu; }
    float peak() { return snap.peak; }
    float pitch() { return snap.pitch; }
    float beat() { return snap.beat; }
    float mad() { return snap.mad; }
    float band(int n) { return snap.bands[constrain(n, 0, 7)]; }
}
#include "VmEngine.h"

// Keep Sun's HSV channels intact for comparison before FastLED conversion.
struct CHSV {
    uint8_t hue, sat, val;
    CHSV(uint8_t h, uint8_t s, uint8_t v) : hue(h), sat(s), val(v) {}
};
struct CRGB;
void hsv2rgb_rainbow(const CHSV&, CRGB&);
static bool convertRainbow = false;
struct CRGB {
    uint8_t r, g, b;
    static const CRGB Black;
    CRGB(uint8_t r = 0, uint8_t g = 0, uint8_t b = 0) : r(r), g(g), b(b) {}
    CRGB(CHSV c) : CRGB(c.hue, c.sat, c.val) {
        if (convertRainbow) {
            hsv2rgb_rainbow(c, *this);
        }
    }
    void nscale8(uint8_t scale) {
        r = r * (scale + 1) >> 8;
        g = g * (scale + 1) >> 8;
        b = b * (scale + 1) >> 8;
    }
};
const CRGB CRGB::Black{};
CRGB leds[320];
void fill_solid(CRGB* pixels, int n, CRGB color) {
    std::fill_n(pixels, n, color);
}
CRGB blend(CRGB a, CRGB b, uint8_t amount) {
    auto mix = [amount](int x, int y) {
        return (x * (256 - amount) + y * (amount + 1)) >> 8;
    };
    return CRGB(mix(a.r,b.r), mix(a.g,b.g), mix(a.b,b.b));
}
#include "PixelFrame.h"
#include "PixelOutput.h"
#include "SunPanels.h"

static void emit(const char* mode, FrameState& state, const vm::Program& program, bool hsv = false) {
    RenderTune tune;
    tune.peak = 1000;
    fill_solid(leds, 64, CRGB::Black);
    state.render(&program, tune, 64, 64, 0.016f, 1.f);
    uint8_t pixels[192];
    if (hsv) {
        for (int i = 0; i < 64; ++i) {
            pixels[i*3] = leds[i].r;
            pixels[i*3+1] = leds[i].g;
            pixels[i*3+2] = leds[i].b;
        }
    } else {
        packPixels(leds, pixels, 64, 255, true, false);
    }
    printf("%s ", mode);
    for (unsigned value : pixels) {
        printf("%02x", value);
    }
    puts("");
}

int main() {
    vm::Compiler vmRgb("rgb(band(floor(i/8)),vu()+beat()*0.5,peak()*(i+1)/n)");
    if (!vmRgb.compile()) {
        fprintf(stderr, "%s\n", vmRgb.err.c_str());
        return 1;
    }
    vm::Program cube{}, sun{};
    cube.cymatic = true;
    sun.sun = true;
    FrameState rgbState, cubeState, sunState;
    audio::Analysis analysis;
    float dc = 0;
    std::ifstream input("input.pcm", std::ios::binary);
    while (input.peek() != EOF) {
        uint8_t bytes[audio::FFT_N * 2] = {};
        input.read(reinterpret_cast<char*>(bytes), sizeof(bytes));
        int32_t slots[audio::FFT_N];
        for (int i = 0; i < audio::FFT_N; ++i) {
            slots[i] = int16_t(bytes[2*i] | (bytes[2*i+1] << 8)) * 65536;
        }
        float mad = audio::normalizeBlock(slots, audio::vReal, dc, 1.5f);
        analysis.process(audio::snap, mad, 0, 0.016f, 1.5f, 0.6f);
        emit("rgb", rgbState, vmRgb.prog);
        emit("cube", cubeState, cube);
        emit("sun", sunState, sun, true);
    }
    checkSunPanels(sun);
    return input.bad() ? 1 : 0;
}
