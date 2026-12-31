#pragma once
#include <stdint.h>

namespace doorbell {

// These deadlines can go unchecked for months. Use boot-relative milliseconds,
// never a wall clock or a widened value from the wrapping millis() API.
struct Deadline {
    uint64_t dueMs = 0;

    void arm(uint64_t nowMs, uint32_t delayMs) {
        dueMs = nowMs + delayMs;
    }

    bool pending(uint64_t nowMs) const {
        return nowMs < dueMs;
    }

    bool consume(uint64_t nowMs) {
        if (!dueMs || pending(nowMs)) {
            return false;
        }
        dueMs = 0;
        return true;
    }
};

// Single owner: the Wi-Fi receive callback. Repeated burst copies never
// refresh the window. A network, zone or sequence change is a separate alert.
class AlertHistory {
    struct Entry {
        Deadline expires;
        uint32_t sequence;
        uint16_t network;
        uint8_t leader;
    };

    static constexpr int capacity = 24;
    Entry entries[capacity] = {};
    int next = 0;

public:
    bool accept(uint64_t nowMs, uint16_t network, uint8_t leader, uint32_t sequence) {
        for (const Entry& item : entries) {
            if (item.sequence == sequence && item.network == network &&
                item.leader == leader && item.expires.pending(nowMs)) {
                return false;
            }
        }
        Entry& item = entries[next];
        item.network = network;
        item.leader = leader;
        item.sequence = sequence;
        item.expires.arm(nowMs, 15000);
        next = (next + 1) % capacity;
        return true;
    }
};

inline bool motorOn(uint32_t nowMs, uint32_t startMs) {
    const uint32_t phaseMs = (nowMs - startMs) % 1000;
    return phaseMs < 250 || (phaseMs >= 370 && phaseMs < 620);
}

} // namespace doorbell
