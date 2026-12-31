#pragma once
#include <stdint.h>

namespace emberHealth {
constexpr uint32_t stallMs = 60000;
constexpr uint64_t maintenanceMs = 24ULL * 60 * 60 * 1000;

// Sample renderer progress relayed by the main loop, or OTA callback progress.
class Monitor {
    uint32_t lastMs_ = 0;
    uint32_t previous_ = 0;
    bool started_ = false;
public:
    bool stalled(uint32_t nowMs, uint32_t heartbeat) {
        if (!started_ || heartbeat != previous_) {
            started_ = true;
            previous_ = heartbeat;
            lastMs_ = nowMs;
        }
        return uint32_t(nowMs - lastMs_) >= stallMs;
    }
};
}
