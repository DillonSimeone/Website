#include "Strip.h"
#include "Storage.h"
#include "PatternVM.h"

namespace {
// Changes to saved length only take effect after reboot.
int activeCount = 0;
CRGB* leds = nullptr;
PatternVM vm;

// --- LED Update ---
unsigned long lastLedUpdate = 0;
const unsigned long LED_UPDATE_INTERVAL = 33; // ~30fps
}

void updateLeds() {
    if (!leds) {
        return;
    }

    // Rate limit LED updates
    unsigned long now = millis();
    if (now - lastLedUpdate < LED_UPDATE_INTERVAL) return;
    lastLedUpdate = now;

    // WebSocket edits take effect between frames.
    static String code;
    if (refreshPattern(code)) {
        vm.resetVariables();
    }
    float t = now / 1000.0f;

    for (int i = 0; i < activeCount; i++) {
        vm.run(code, i, activeCount, t);
        leds[i] = vm.getColor();

        // Yield every 10 pixels to let async tasks run
        if (i % 10 == 9) {
            yield();
        }
    }
    FastLED.show();
}

// --- FastLED Init ---
void initFastLED() {
    activeCount = settings.pixelCount;
    leds = new CRGB[activeCount];
    FastLED.addLeds<WS2812B, 2, GRB>(leds, activeCount);
    FastLED.setBrightness(settings.brightness);
}

void setBrightness(int value) {
    settings.brightness = constrain(value, 0, 255);
    FastLED.setBrightness(settings.brightness);
}
