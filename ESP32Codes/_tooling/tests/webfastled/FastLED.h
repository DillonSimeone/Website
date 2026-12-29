#pragma once

// Test the VM's normalized channels directly, before FastLED color conversion.
struct CHSV {
    CHSV(float, float, float) {}
};
struct CRGB {
    CRGB(float, float, float) {}
    CRGB(CHSV) {}
};
