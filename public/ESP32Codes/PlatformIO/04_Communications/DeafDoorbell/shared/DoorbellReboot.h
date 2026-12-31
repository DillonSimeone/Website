#pragma once
#include <C3BootReport.h>
#include <Rejuvenation.h>

namespace doorbellReboot {
struct State {
    uint32_t sequence;
};
static RTC_NOINIT_ATTR rejuvenation::Record<State> memory;
#ifdef DOORBELL_LEADER_BOOT
constexpr auto variant = "doorbell-leader";
constexpr uint32_t tag = 0x444c0001;
#elif defined(REPEATER_ONLY)
constexpr auto variant = "doorbell-repeater";
constexpr uint32_t tag = 0x44520001;
#else
constexpr auto variant = "doorbell-follower";
constexpr uint32_t tag = 0x44460001;
#endif
static rejuvenation::Controller<State> controller(memory, tag);

inline void service(bool busy, bool healthy, uint32_t sequence) {
    static uint32_t cycles = 0;
    ++cycles;
    const uint32_t now = millis();
    if (c3Boot::due(now)) {
        c3Boot::report(variant, now, cycles, healthy ? "ok" : "boot-failed");
    }
    // Leave the leader and receivers on different maintenance schedules.
    rejuvenation::Policy policy;
#ifndef DOORBELL_LEADER_BOOT
    policy.ageMs += 3600000;
#endif
    if (controller.ready(busy || !healthy, policy)) {
        controller.restart({sequence});
    }
}
}
