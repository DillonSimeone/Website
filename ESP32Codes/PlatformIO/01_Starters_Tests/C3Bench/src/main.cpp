#include <Arduino.h>
#include <C3BootReport.h>
#include "Measurement.h"
#include "Indicator.h"

constexpr uint8_t microphonePin = 3;
constexpr uint8_t microphoneGroundPin = 4;
static uint32_t windows = 0;

void setup() {
    // Direct-plug MAX4466 return. Keep it low through the entire measurement.
    pinMode(microphoneGroundPin, OUTPUT_OPEN_DRAIN);
    digitalWrite(microphoneGroundPin, LOW);
    Serial.begin(115200);
    // At 350 ms the direct-plug module still clipped the first ADC window.
    delay(900);
    analogReadResolution(12);
    analogSetPinAttenuation(microphonePin, ADC_11db);
    const unsigned initial = analogRead(microphonePin);
    Serial.printf("C3Bench GPIO3 before LED init %u\n", initial);
    indicator::begin();
}

void loop() {
    indicator::poll();
    bench::Window window;
    uint32_t nextUs = micros();
    for (unsigned i = 0; i < bench::samples; ++i) {
        const int32_t waitUs = int32_t(nextUs - micros());
        if (waitUs > 0) {
            delayMicroseconds(waitUs);
        }
        const unsigned lateUs = micros() - nextUs;
        window.add(analogRead(microphonePin), lateUs);
        nextUs += bench::periodUs;
    }
    ++windows;
    Serial.printf("@C3BENCH 1 %lu %lu %u %u %u %u %.2f %.2f %.2f %s\n",
            (unsigned long)windows, (unsigned long)millis(), window.minimum, window.maximum,
            window.clipped, window.late, window.rms(), window.low.amplitude(), window.high.amplitude(),
            indicator::state());
    const uint32_t nowMs = millis();
    if (c3Boot::due(nowMs)) {
        c3Boot::report("bench", nowMs, windows, "ok");
    }
    delay(5);
}
