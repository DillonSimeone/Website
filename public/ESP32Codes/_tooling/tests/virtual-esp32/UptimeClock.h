#pragma once
#include <cassert>
#include <stdint.h>

namespace virtualEsp {

// Jump between observable events without sleeping or iterating every millisecond.
// One instance per uninterrupted boot. Expose both ESP32 timer widths.
struct UptimeClock {
    uint64_t uptimeMs = 0;

    uint32_t millis32() const {
        return static_cast<uint32_t>(uptimeMs);
    }

    void advanceTo(uint64_t nextMs) {
        assert(nextMs >= uptimeMs);
        uptimeMs = nextMs;
    }

    void advance(uint64_t deltaMs) {
        advanceTo(uptimeMs + deltaMs);
    }
};

} // namespace virtualEsp
