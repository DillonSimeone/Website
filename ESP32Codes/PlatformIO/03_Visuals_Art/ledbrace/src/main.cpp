#include "Pixels.h"

bool ready = false;

void setup() {
    Serial.begin(115200);
    ready = brace::begin();
    strip.begin();
    strip.show();
}

void loop() {
    static unsigned long lastMicMs = 0;
    const unsigned long nowMs = millis();
    if (!ready || nowMs - lastMicMs < 10) {
        delay(1);
        return;
    }
    lastMicMs = nowMs;
    const int16_t sample = brace::sample();
    Serial.println(sample);
    const int intensity = brace::intensity(sample, 5);
    brace::drive(intensity, intensity);
    renderLevel(intensity);
}
