#pragma once
#include <Arduino.h>

namespace indicator {
constexpr uint8_t pin = 5;

struct Step {
    const char* name;
    uint8_t red;
    uint8_t green;
    uint8_t blue;
};

constexpr Step steps[] = {
    {"red", 32, 0, 0},
    {"green", 0, 32, 0},
    {"blue", 0, 0, 32},
    {"white", 16, 16, 16},
    {"off", 0, 0, 0}
};
constexpr unsigned off = 4;
static unsigned current = off;
static uint32_t changedMs = 0;

inline void show(unsigned index) {
    const auto& step = steps[index];
    neopixelWrite(pin, step.red, step.green, step.blue);
    current = index;
    changedMs = millis();
}

inline void begin() {
    show(off);
}

inline const char* state() {
    return steps[current].name;
}

inline void poll() {
    static char command[16];
    static size_t length = 0;
    for (unsigned i = 0; i < 32 && Serial.available(); ++i) {
        const char byte = Serial.read();
        if (byte == '\n') {
            if (length == 8 && memcmp(command, "BENCHLED", 8) == 0 && current == off) {
                show(0);
            }
            length = 0;
        } else if (length < sizeof(command)) {
            command[length++] = byte;
        }
    }
    if (current < off && millis() - changedMs >= 1100) {
        show(current + 1);
    }
}
} // namespace indicator
