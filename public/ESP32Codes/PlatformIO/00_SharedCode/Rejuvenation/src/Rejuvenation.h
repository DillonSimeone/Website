#pragma once
#include <stdint.h>
#include <string.h>
#include <type_traits>

namespace rejuvenation {

constexpr uint64_t dayMs = 86400000;
struct Policy {
    uint64_t ageMs = 7 * dayMs;
    uint32_t minimumBlock = 24 * 1024;
    uint32_t quietMs = 180000;
    uint32_t warmupMs = 600000;
};

class Gate {
    bool armed_ = false;
    bool inhibitHeap_ = false;
    uint64_t since_ = 0;
public:
    void resumed() { inhibitHeap_ = true; }
    bool poll(uint64_t now, uint32_t largest, bool busy, const Policy& policy) {
        if (now < policy.warmupMs) {
            return false;
        }
        // A permanently small heap must not create a chain of short boots.
        if (largest >= policy.minimumBlock + 4096) {
            inhibitHeap_ = false;
        }
        if (!armed_ && (now >= policy.ageMs || (!inhibitHeap_ && largest < policy.minimumBlock))) {
            armed_ = true;
            since_ = now;
        }
        if (busy) {
            since_ = now;
        }
        return armed_ && !busy && now - since_ >= policy.quietMs;
    }
};

// Plain storage only. No C++ initializer may overwrite RTC memory at startup.
template<typename State>
struct Record {
    static_assert(std::is_trivially_copyable<State>::value && sizeof(State) <= 512, "Use a small value snapshot");
    uint32_t marker;
    uint32_t check;
    unsigned char bytes[sizeof(State)];

    uint32_t checksum(uint32_t tag) const {
        uint32_t sum = tag;
        for (auto byte : bytes) {
            sum = (sum ^ byte) * 16777619u;
        }
        return sum;
    }

    void save(uint32_t tag, const State& state) {
        marker = 0;
        memcpy(bytes, &state, sizeof(State));
        check = checksum(tag);
        marker = 0x48594731;
    }

    bool consume(bool software, uint32_t tag, State& state) {
        const bool valid = software && marker == 0x48594731 && check == checksum(tag);
        marker = 0;
        if (valid) {
            memcpy(&state, bytes, sizeof(State));
        }
        return valid;
    }
};
}

#if defined(CONFIG_IDF_TARGET_ESP32C3) && defined(ARDUINO)
#include <Arduino.h>
#include <esp_attr.h>
#include <esp_system.h>
#include <esp_timer.h>
#include <C3BootReport.h>

namespace rejuvenation {

template<typename State>
class Controller {
    Record<State>& rtc_;
    const uint32_t tag_;
    Gate gate_;
    uint64_t nextMs_ = 0;
    bool activity_ = false;
public:
    Controller(Record<State>& rtc, uint32_t tag) : rtc_(rtc), tag_(tag) {}

    bool begin(State& out) {
        if (!rtc_.consume(esp_reset_reason() == ESP_RST_SW, tag_, out)) {
            return false;
        }
        gate_.resumed();
        c3Boot::hygiene() = true;
        return true;
    }

    bool ready(bool busy, const Policy& policy = Policy()) {
        activity_ |= busy;
        const uint64_t now = esp_timer_get_time() / 1000ULL;
        if (now < nextMs_) {
            return false;
        }
        nextMs_ = now + 1000;
        const bool due = gate_.poll(now, ESP.getMaxAllocHeap(), activity_, policy);
        activity_ = false;
        return due;
    }

    void restart(const State& state) {
        rtc_.save(tag_, state);
        esp_restart();
    }
};
}
#endif
