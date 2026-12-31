#pragma once
#include "Spectrum16.h"
#ifdef USE_FASTLED
    #include <FastLED.h>
    CRGB leds[LED_COUNT];
#else
    #include <Adafruit_NeoPixel.h>
    Adafruit_NeoPixel strip(LED_COUNT, LED_PIN, NEO_GRB + NEO_KHZ800);
#endif

namespace spectrum16 {
float currentHue = 0;
float targetHue = 0;
float hueDecayRate = 0.2;

void ledSetup() {
#ifdef USE_FASTLED
    FastLED.addLeds<WS2812, LED_PIN, GRB>(leds, LED_COUNT);
    FastLED.setBrightness(LED_BRIGHTNESS);
#else
    strip.begin();
    strip.setBrightness(LED_BRIGHTNESS);
    strip.show();
#endif
}

// ===== LED APPLY COLOR =====
void ledApplyHue(float hue) {
#ifdef USE_FASTLED
    for (int i = 0; i < LED_COUNT; i++) {
        leds[i] = CHSV((uint8_t)hue, 255, 255);
    }
    FastLED.show();
#else
    uint32_t color = strip.ColorHSV((uint16_t)(hue * 182));
    color = strip.gamma32(color);
    for (int i = 0; i < LED_COUNT; i++) {
        strip.setPixelColor(i, color);
    }
    strip.show();
#endif
}

void ledFreqAmp() {
    float freq = constrain(audioFrequency, 10.0, 4000.0);
    targetHue = map(freq, 10, 4000, 0, 255);
    currentHue += (targetHue - currentHue) * hueDecayRate;

    uint16_t mag = constrain(audioMagnitude, 30, 500);
    uint8_t brightness = map(mag, 30, 500, 0, LED_BRIGHTNESS);

#ifdef USE_FASTLED
    FastLED.setBrightness(brightness);
#else
    strip.setBrightness(brightness);
#endif

    ledApplyHue(currentHue);
}

} // namespace spectrum16
