#pragma once

#include <stddef.h>
#include <stdint.h>

namespace bleNotifications {

// ATT Handle Value Notification uses one opcode byte and two handle bytes.
constexpr size_t capacity(uint16_t mtu) {
    return mtu > 3 ? mtu - 3 : 0;
}

constexpr bool subscribed(uint16_t cccd) {
    return (cccd & 1u) != 0;
}

// Preserve each stack's setValue overload and notify semantics. Call from a task.
template<typename Characteristic, typename... Args>
inline void publish(Characteristic& characteristic, Args&&... args) {
    characteristic.setValue(static_cast<Args&&>(args)...);
    characteristic.notify();
}

} // namespace bleNotifications
