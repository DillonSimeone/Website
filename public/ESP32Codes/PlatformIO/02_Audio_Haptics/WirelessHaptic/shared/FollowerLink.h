#pragma once

#include "HapticProtocol.h"

struct FollowerFrame {
    HapticMessage packet;
    uint64_t receivedMs;

    HapticCommand command(int channel, uint64_t nowMs, float& envelope) const {
        // The leader normally broadcasts every 8 ms. Never replay an expired effect.
        if (nowMs - receivedMs >= 500 || packet.channels[channel].mode > 3) {
            envelope = 0;
            return {};
        }
        const auto cmd = packet.channels[channel];
        const float target = cmd.mode ? cmd.intensity : 0;
        envelope = target > envelope ? target : envelope * 0.97f;
        return cmd;
    }
};

#ifdef ARDUINO
#include <esp_timer.h>
inline bool decodeFollowerFrame(const uint8_t* bytes, int length, FollowerFrame& frame) {
    if (!decodeHapticMessage(bytes, length, frame.packet)) {
        return false;
    }
    frame.receivedMs = esp_timer_get_time() / 1000ULL;
    return true;
}
#endif
