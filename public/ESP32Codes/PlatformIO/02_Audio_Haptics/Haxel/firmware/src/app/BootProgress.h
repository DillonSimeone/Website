#pragma once
#if defined(CONFIG_IDF_TARGET_ESP32C3)
#include <atomic>
#include <cstdint>

namespace haxel::app {
inline std::atomic<uint32_t> engineTicks{0};
inline std::atomic<bool> motorActivity{true};
inline std::atomic<bool> engineFault{false};
}
#endif
