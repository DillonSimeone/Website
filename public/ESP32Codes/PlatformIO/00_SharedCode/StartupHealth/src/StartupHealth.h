#pragma once
#include "StartupPolicy.generated.h"

namespace startupHealth {

enum class Reset { cold, crash, software, other };

struct Record {
    uint32_t image;
    uint32_t flags;
    uint32_t check;

    enum : uint32_t { armed = 0x100, forced = 0x200, timeout = 0x400 };

    void store(uint32_t id, uint32_t state) {
        image = id;
        flags = state;
        check = recordStamp(id, state);
    }

    void clear() {
        check = 0;
        flags = 0;
    }

    Action start(uint32_t id, Reset reason, bool pending, bool fallback) {
        const bool valid = recordMatches(image, check, id, flags);
        const bool software = reason == Reset::software;
        const bool repair = forcedRepair(valid, software, flags);
        const uint32_t failures = crashCount(valid, reason == Reset::crash, software, flags);
        store(id, armRecord(failures));
        return bootDecision(pending, fallback, repair, failures);
    }
};

class Policy {
    uint32_t sinceMs_ = 0;
    uint32_t progressMs_ = 0;
    uint32_t previous_ = 0;
    bool started_ = false;
public:
    Action poll(uint32_t nowMs, uint32_t progress, bool healthy, bool pending, bool fallback) {
        if (!started_) {
            started_ = true;
            sinceMs_ = progressMs_ = nowMs;
            previous_ = progress;
        }
        // Keep the pre-update gap even when a stalled producer just resumed.
        const uint32_t gapMs = tickDelta(nowMs, progressMs_);
        const bool changed = progress != previous_;
        const Action decision = pollDecision(pending, fallback, healthy, changed || gapMs == 0,
                                             tickDelta(nowMs, sinceMs_), gapMs);
        if (changed && decision != Action::rollback && decision != Action::repair) {
            previous_ = progress;
            progressMs_ = nowMs;
        }
        return decision;
    }
};
}
