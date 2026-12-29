#pragma once
#include "Animations.h"

inline unsigned long bootButtonDownMs = 0;
inline bool bootPressed = false;

inline void serviceBootButton(unsigned long now) {
    if (digitalRead(BOOT_PIN) == LOW) {
        if (!bootPressed) {
            bootPressed = true;
            bootButtonDownMs = now;
        } else if (now - bootButtonDownMs >= BOOT_HOLD_TIME_MS) {
            DEBUG_PRINTLN(">>> BOOT BUTTON HELD 3S: Resetting Network ID to Unpaired Mode!");
            saveNetworkId(0);
            pairingModeStartMs = millis();

#ifdef REPEATER_ONLY
            for (int i = 0; i < 3; i++) {
                digitalWrite(ONBOARD_LED, LOW);
                delay(80);
                digitalWrite(ONBOARD_LED, HIGH);
                delay(80);
            }
#else
            fill_solid(leds, LED_COUNT, CRGB(255, 120, 0));
            FastLED.setBrightness(200);
            showMatrix();
            delay(300);
            fill_solid(leds, LED_COUNT, CRGB::Black);
            showMatrix();
#endif

            bootPressed = false;
        }
    } else {
        bootPressed = false;
    }
}
