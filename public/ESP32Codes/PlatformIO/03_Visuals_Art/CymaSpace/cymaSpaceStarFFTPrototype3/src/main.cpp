#include <StarAudio.h>
starAudio::Analyzer analyzer;

#include "Trails.h"

void setup() {
    Serial.begin(57600);
    Serial.println("resetting");
    analyzer.begin(6);
    FastLED.addLeds<WS2812, DATA_PIN, COLOR_ORDER>(leds, NUM_LEDS);
    FastLED.setBrightness(BRIGHTNESS);
    initActivePixels();
}

void loop() {
    starAudio::Peak peak;
    if (!analyzer.read(peak)) {
        return;
    }
    const auto color = trailColor(peak);
    if (spawnTrail(peak, color)) {
        printColor(color, "FFTHue: ");
        printPeak(peak, 1);
        spawnPixel(color.hue, color.brightness);
    }
    clearInactivePixels();
    moveAndDespawnPixels();
    FastLED.show();
}
