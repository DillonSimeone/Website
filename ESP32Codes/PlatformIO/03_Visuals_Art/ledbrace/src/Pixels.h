#pragma once
#include <Adafruit_NeoPixel.h>
#include <BraceInput.h>

constexpr int pixelCount = 21;
Adafruit_NeoPixel strip(pixelCount, brace::ledPin, NEO_GRB + NEO_KHZ800);
int ledBrightness[pixelCount] = {};

void renderLevel(int intensity) {
    const int lit = map(intensity, 0, 255, 0, pixelCount);
    int targetBrightness[pixelCount] = {};
    for (int i = 0; i < lit; ++i) {
        targetBrightness[i] = random(100, 255);
    }
    for (int i = 0; i < pixelCount; ++i) {
        if (ledBrightness[i] < targetBrightness[i]) {
            ++ledBrightness[i];
        } else if (ledBrightness[i] > targetBrightness[i]) {
            --ledBrightness[i];
        }
        uint32_t color = strip.Color(
            map(ledBrightness[i], 0, 255, 0, random(0, 255)),
            map(ledBrightness[i], 0, 255, 0, random(0, 255)),
            map(ledBrightness[i], 0, 255, 0, random(0, 255))
        );
        strip.setPixelColor(i, color);
    }
    strip.show();  // Update the LED strip with the new brightness values
}
