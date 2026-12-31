#pragma once
#include <Arduino.h>
#include "GloveState.h"

namespace glove {

class Motors {
    const uint8_t (&pins)[4];
    Pulse pulses[4];

public:
    explicit Motors(const uint8_t (&outputs)[4]) : pins(outputs) {}

    void begin() {
        for (auto pin : pins) {
            pinMode(pin, OUTPUT);
            digitalWrite(pin, LOW);
        }
    }

    void trigger(int index, uint32_t nowMs) {
        pulses[index].trigger(nowMs);
        digitalWrite(pins[index], HIGH);
    }

    void service(uint32_t nowMs) {
        for (int i = 0; i < 4; ++i) {
            if (pulses[i].finished(nowMs)) {
                digitalWrite(pins[i], LOW);
            }
        }
    }
};

class Hand {
    const uint8_t inputs[4] = {17, 16, 6, 4};
    const uint8_t outputs[4] = {5, 23, 22, 21};
    Sensor sensors[4];
    Motors motors{outputs};
    uint32_t lastMs = 0;

public:
    Packet packet;

    void begin() {
        for (auto pin : inputs) {
            pinMode(pin, INPUT);
        }
        motors.begin();
        Serial.begin(9600);
    }

    bool sample(uint32_t nowMs, bool trace) {
        motors.service(nowMs);
        if (nowMs - lastMs < 10) {
            return false;
        }
        lastMs = nowMs;
        for (int i = 0; i < 4; ++i) {
            if (!sensors[i].update(digitalRead(inputs[i]) == HIGH, nowMs)) {
                continue;
            }
            packet.finger[i] = sensors[i].stable;
            if (trace) {
                Serial.printf("Hallway Sensor %d state changed to: %d\r\n", i + 1, int(sensors[i].stable));
            }
            if (sensors[i].stable) {
                motors.trigger(i, nowMs);
            }
        }
        return true;
    }
};

} // namespace glove
