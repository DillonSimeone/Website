#pragma once
#include <stdint.h>

namespace haxel::app {

struct Cadence {
    static constexpr uint32_t engineMs = 4;
    static constexpr uint32_t ledMs = 33;
    static constexpr uint32_t houseMs = 20;

    struct Due {
        bool controls;
        bool displayAndBroadcast;
        bool radioPower;
    };

    Due advance() {
        ++tick;
        const Due due{tick % (100 / houseMs) == 0,
                      tick % (200 / houseMs) == 0,
                      tick == 30000 / houseMs};
        if (due.radioPower) {
            tick = 0;
        }
        return due;
    }

    bool stopEdge(bool pressed) {
        const bool asserted = pressed && !latched;
        latched = pressed;
        return asserted;
    }

private:
    uint16_t tick = 0;
    bool latched = false;
};

} // namespace haxel::app
