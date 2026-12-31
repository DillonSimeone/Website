#pragma once
#include <stdint.h>

namespace settingsPublish {
// One instance per live settings stream. Claim under the caller's state lock.
// Count attempts so a failing filesystem cannot cause a tight retry loop.
class WriteWindow {
    uint32_t lastMs_ = 0;
    bool started_ = false;
public:
    bool claim(uint32_t nowMs, bool force = false) {
        if (!force && started_ && uint32_t(nowMs - lastMs_) < 5000u) {
            return false;
        }
        lastMs_ = nowMs;
        started_ = true;
        return true;
    }
};

} // namespace settingsPublish
