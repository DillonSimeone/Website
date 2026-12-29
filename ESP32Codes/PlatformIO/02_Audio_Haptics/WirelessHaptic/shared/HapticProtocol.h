#pragma once

#include <stddef.h>
#include <stdint.h>
#include <string.h>

// Wire order is bass, mid, treble, transient. The prefix excludes the NUL.
constexpr int MAX_CHANNELS = 4;
constexpr char HAPTIC_FILTER_STR[] = "HAPTIC";
constexpr size_t HAPTIC_FILTER_LEN = sizeof(HAPTIC_FILTER_STR) - 1;

struct HapticCommand {
    uint8_t mode;          // Off, forward, reverse or alternating.
    uint8_t intensity;     // Motor speed or amplitude, 0 to 255.
    uint8_t dayTonPattern; // DRV2605L ROM effect, ignored by the simple follower.
};

struct __attribute__((packed)) HapticMessage {
    char filter[HAPTIC_FILTER_LEN];
    HapticCommand channels[MAX_CHANNELS];
};

static_assert(sizeof(HapticCommand) == 3, "Unexpected haptic command padding");
static_assert(offsetof(HapticMessage, channels) == 6, "HAPTIC prefix changed");
static_assert(sizeof(HapticMessage) == 18, "Incompatible wireless haptic packet");

inline bool decodeHapticMessage(const uint8_t* bytes, int length, HapticMessage& message) {
    if (!bytes || length < static_cast<int>(sizeof(message))) {
        return false;
    }
    if (memcmp(bytes, HAPTIC_FILTER_STR, HAPTIC_FILTER_LEN) != 0) {
        return false;
    }
    memcpy(&message, bytes, sizeof(message));
    return true;
}
