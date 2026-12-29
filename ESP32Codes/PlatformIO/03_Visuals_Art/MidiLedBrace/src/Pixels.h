#pragma once
#include <Adafruit_NeoPixel.h>
#include <BraceInput.h>

#define NUM_LEDS 49
Adafruit_NeoPixel strip = Adafruit_NeoPixel(NUM_LEDS, brace::ledPin, NEO_GRB + NEO_KHZ800);
unsigned long lastColorChange = 0;
const unsigned long colorChangeInterval = 10;  // Base interval for color change

// Color transition variables
uint32_t currentColor = strip.Color(0, 0, 255);   // Start with blue
uint32_t targetColor = strip.Color(255, 0, 255);  // End with purple
float colorTransitionProgress = 0.0;              // Progress of color transition
int colorTransitionSpeed = 5;                     // Transition speed (lower is faster, higher is slower)

// LED brightness transition variables
float targetBrightness = 0.0;   // Target brightness for LEDs
float currentBrightness = 0.0;  // Current brightness for LEDs

inline void renderPixels(unsigned long currentMillis) {
    // Handle LED color transitions
    if (currentMillis - lastColorChange >= colorChangeInterval) {
        lastColorChange = currentMillis;

        // Interpolate between current and target colors
        uint32_t newColor = strip.Color(
            (uint8_t)((targetColor >> 16 & 0xFF) * colorTransitionProgress + (currentColor >> 16 & 0xFF) * (1.0 - colorTransitionProgress)),
            (uint8_t)((targetColor >> 8 & 0xFF) * colorTransitionProgress + (currentColor >> 8 & 0xFF) * (1.0 - colorTransitionProgress)),
            (uint8_t)((targetColor & 0xFF) * colorTransitionProgress + (currentColor & 0xFF) * (1.0 - colorTransitionProgress)));

        // Update LED color and brightness
        for (int i = 0; i < strip.numPixels(); i++) {
            uint32_t colorToSet = strip.Color(
                (uint8_t)((newColor >> 16 & 0xFF) * currentBrightness / 255),
                (uint8_t)((newColor >> 8 & 0xFF) * currentBrightness / 255),
                (uint8_t)((newColor & 0xFF) * currentBrightness / 255));
            strip.setPixelColor(i, colorToSet);
        }
        strip.show();

        // Update color transition progress
        colorTransitionProgress += 1.0 / colorTransitionSpeed;  // Increment progress based on transition speed
        if (colorTransitionProgress >= 1.0) {
            colorTransitionProgress = 0.0;
            currentColor = targetColor;
            targetColor = (targetColor == strip.Color(255, 0, 255)) ? strip.Color(0, 0, 255) : strip.Color(255, 0, 255);  // Swap between two colors
        }
    }

    // Handle LED brightness transitions
    static unsigned long lastBrightnessUpdate = 0;
    const unsigned long brightnessUpdateInterval = 10;  // Update interval for LED brightness

    if (currentMillis - lastBrightnessUpdate >= brightnessUpdateInterval) {
        lastBrightnessUpdate = currentMillis;

        // Interpolate between current and target brightness
        currentBrightness += (targetBrightness - currentBrightness) / colorTransitionSpeed;
        if (abs(currentBrightness - targetBrightness) < 1) {
            currentBrightness = targetBrightness;
        }
    }
}
