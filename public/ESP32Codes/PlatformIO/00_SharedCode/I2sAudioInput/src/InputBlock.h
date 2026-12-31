#pragma once
#include <driver/i2s.h>
#include <stddef.h>

namespace i2sAudioInput {

// Only initialized callers may wait for DMA. Never expose stale or partial slots.
template<size_t N>
size_t readBlock(i2s_port_t port, int32_t (&samples)[N], uint32_t timeoutTicks) {
    size_t bytes = 0;
    if (i2s_read(port, samples, sizeof(samples), &bytes, timeoutTicks) != ESP_OK ||
        bytes > sizeof(samples) || bytes % sizeof(samples[0])) {
        return 0;
    }
    return bytes / sizeof(samples[0]);
}

} // namespace i2sAudioInput
