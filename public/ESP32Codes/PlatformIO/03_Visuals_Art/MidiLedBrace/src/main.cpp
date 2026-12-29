#include "MotionMidi.h"
#include "Pixels.h"

bool ready = false;

void setup() {
    Serial.begin(115200);
    strip.begin();
    strip.show();
    ready = brace::begin() && beginMotion();
}

void updateMotors(Motion motion, int16_t sample) {
    const int intensity = brace::intensity(sample, 50);
    if (abs(static_cast<int>(sample)) <= 50) {
        brace::drive(0, 0);
        targetBrightness = 0;
        return;
    }
    const int left = constrain(map(motion.pitch, -180, 180, 0, 255), 0, 255);
    const int right = constrain(map(motion.yaw, -180, 180, 0, 255), 0, 255);
    brace::drive(min(255, left + intensity), min(255, right + intensity));
    targetBrightness = map(intensity, 0, 255, 0, NUM_LEDS);
}

void loop() {
    static unsigned long lastMicMs = 0;
    const unsigned long nowMs = millis();
    if (!ready) {
        delay(10);
        return;
    }
    if (nowMs - lastMicMs >= 10) {
        lastMicMs = nowMs;
        const Motion motion = updateMotion();
        updateMotors(motion, brace::sample());
    }
    renderPixels(nowMs);
}
