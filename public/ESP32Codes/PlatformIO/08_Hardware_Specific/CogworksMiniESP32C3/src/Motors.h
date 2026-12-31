#pragma once
#include <Spectrum16.h>
const int motorPins[] = {9, 10, 20, 21};
// make thresholds one per motor
int motorThresholds[] = {1000, 1000, 1000, 1000};

void motorControl(uint8_t pin, uint16_t threshold) {
    static bool initializedPins[40] = { false };
    if (!initializedPins[pin]) {
        pinMode(pin, OUTPUT);
        initializedPins[pin] = true;
    }
    digitalWrite(pin, spectrum16::audioMagnitude > threshold ? HIGH : LOW);
}
