#include <Arduino.h>
#include "Envelope.h"

static Envelope envelope;
static uint32_t lastMs = 0;

void setup() {
    Serial.begin(115200);
}

void loop() {
    const uint32_t nowMs = millis();
    if (nowMs - lastMs >= 100) {
        lastMs = nowMs;
        // Replace the synthetic input with a driver in its own file.
        const float sample = (nowMs / 1000) % 2 ? 1.0f : 0.0f;
        const float level = envelope.update(sample);
        if (Serial && Serial.availableForWrite() >= 32) {
            Serial.printf("level=%.3f\n", level);
        }
    }
    delay(1);
}
