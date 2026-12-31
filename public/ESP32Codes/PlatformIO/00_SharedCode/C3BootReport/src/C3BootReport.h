#pragma once
#include <Arduino.h>
#if defined(CONFIG_IDF_TARGET_ESP32C3)
#include <esp_system.h>
#include <esp_idf_version.h>
#if ESP_IDF_VERSION_MAJOR >= 5
#include <esp_app_desc.h>
#include <esp_random.h>
#else
#include <esp_ota_ops.h>
#endif

namespace c3Boot {

inline bool& hygiene() {
    static bool intentional = false;
    return intentional;
}

#ifdef APOTHEOSIS_FIELD
inline bool due(uint32_t) { return false; }
inline void report(const char*, uint32_t, uint32_t, const char*) {}
#else
// Poll from loop(), never from a renderer, BLE callback or motor task.
inline bool due(uint32_t nowMs) {
    static uint32_t previousMs = 0;
    static bool finished = false;
    if (finished || nowMs > 40000) {
        finished = true;
        return false;
    }
    if (nowMs - previousMs < 1000) {
        return false;
    }
    previousMs = nowMs;
    return true;
}

inline void report(const char* variant, uint32_t nowMs, uint32_t progress, const char* status) {
    if (!Serial) {
        return;
    }
    static const uint32_t boot = esp_random();
#if ESP_IDF_VERSION_MAJOR >= 5
    const auto* description = esp_app_get_description();
#else
    const auto* description = esp_ota_get_app_description();
#endif
    constexpr char digits[] = "0123456789abcdef";
    char id[65];
    for (size_t i = 0; i < 32; ++i) {
        const uint8_t byte = description->app_elf_sha256[i];
        id[i * 2] = digits[byte >> 4];
        id[i * 2 + 1] = digits[byte & 15];
    }
    id[64] = 0;
    char line[200];
    const int size = snprintf(line, sizeof(line), "\n@C3BOOT 1 %s %s %08lx %u %lu %lu %s%s\n",
        variant, id, (unsigned long)boot, (unsigned)esp_reset_reason(),
        (unsigned long)nowMs, (unsigned long)progress, status, hygiene() ? " HYGIENE_REBOOT" : "");
    if (size > 0 && (size_t)size < sizeof(line)) {
        Serial.write((const uint8_t*)line, size);
    }
}

#endif
} // namespace c3Boot
#endif
