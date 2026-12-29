#pragma once
#include <FastLED.h>

#define DATA_PIN 6
#define NUM_LEDS 100
#define LED_PIN 6
#define COLOR_ORDER BRG
#define BRIGHTNESS 255
CRGB leds[NUM_LEDS];

//Animation
#define MAX_ACTIVE_PIXELS 100
struct ActivePixel {
    int position;
    int hue;
    int brightness;
    bool active;
};

ActivePixel activePixels[MAX_ACTIVE_PIXELS];

void initActivePixels() {
    for (int i = 0; i < MAX_ACTIVE_PIXELS; i++) {
        activePixels[i].active = false;
    }
}

void spawnPixel(int hue, int brightness) {
    for (int i = 0; i < MAX_ACTIVE_PIXELS; i++) {
        if (!activePixels[i].active) {
            activePixels[i].position = 0;
            activePixels[i].hue = hue;
            activePixels[i].brightness = brightness;
            activePixels[i].active = true;
            break;
        }
    }
}

void moveAndDespawnPixels() {
    for (int i = 0; i < MAX_ACTIVE_PIXELS; i++) {
        if (activePixels[i].active) {
            leds[activePixels[i].position].nscale8_video(128); // Preserve the original 8-bit fade factor.
            leds[activePixels[i].position] += CHSV(activePixels[i].hue, 255, activePixels[i].brightness);
            activePixels[i].position++;

            if (activePixels[i].position >= NUM_LEDS) {
                activePixels[i].active = false;
            }
        }
    }
}

void clearInactivePixels() {
    for (int i = 0; i < NUM_LEDS; i++) {
        leds[i] = CRGB::Black;
    }
}
