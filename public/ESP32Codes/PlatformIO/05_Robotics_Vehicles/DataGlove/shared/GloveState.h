#pragma once
#include <stdint.h>
#include <string.h>

namespace glove {

struct Packet {
    int32_t finger[4] = {};
};

static_assert(sizeof(Packet) == 16, "Keep the four original ESP32 integers");

inline bool decode(const uint8_t* data, int length, Packet& packet) {
    if (!data || length != sizeof(Packet)) {
        return false;
    }
    Packet candidate;
    memcpy(&candidate, data, sizeof(candidate));
    for (int32_t state : candidate.finger) {
        if (state != 0 && state != 1) {
            return false;
        }
    }
    packet = candidate;
    return true;
}

struct Sensor {
    bool previous = false;
    bool stable = false;
    uint32_t changedMs = 0;

    bool update(bool reading, uint32_t nowMs) {
        if (reading != previous) {
            changedMs = nowMs;
            previous = reading;
        }
        if (reading == stable || nowMs - changedMs <= 50) {
            return false;
        }
        stable = reading;
        return true;
    }
};

struct Pulse {
    bool active = false;
    uint32_t startMs = 0;

    void trigger(uint32_t nowMs) {
        startMs = nowMs;
        active = true;
    }

    bool finished(uint32_t nowMs) {
        if (!active || nowMs - startMs < 100) {
            return false;
        }
        active = false;
        return true;
    }
};

} // namespace glove
