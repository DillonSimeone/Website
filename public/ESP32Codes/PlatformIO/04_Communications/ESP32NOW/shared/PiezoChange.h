#pragma once
#include <stdint.h>

class PiezoChange {
    uint32_t previousMs = 0;
    int last = 0;

public:
    bool due(uint32_t nowMs) {
        if (nowMs - previousMs < 100) {
            return false;
        }
        previousMs = nowMs;
        return true;
    }

    bool changed(int value) {
        if (value - last < 50 && last - value < 50) {
            return false;
        }
        last = value;
        return true;
    }
};
