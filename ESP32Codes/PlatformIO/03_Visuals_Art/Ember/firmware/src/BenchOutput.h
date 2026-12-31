#include <FieldTrace.h>
#pragma once

#if defined(EMBER_AUDIO) && defined(CONFIG_IDF_TARGET_ESP32C3)
namespace benchOutput {
// Latched once before task creation. The offline fixture cannot change settings over HTTP.
static bool enabled = false;
static std::atomic<uint32_t> grb{0};
static std::atomic<uint32_t> writes{0};
static std::atomic<uint32_t> errors{0};

static void configure() {
    enabled = g_currentName == "C3Bench" && !settings.wifiEnabled && !settings.autoCycle &&
        !settings.audioGateEnabled && settings.micSource == 2 && settings.pixelPin == 5 &&
        settings.pixelCount == 1 && settings.micADCPin == 3 && settings.micGndPin == 4;
}

static void record(const uint8_t* data, esp_err_t result) {
    if (result != ESP_OK) {
        ++errors;
        return;
    }
    grb.store((uint32_t(data[0]) << 16) | (uint32_t(data[1]) << 8) | data[2]);
    ++writes;
}

static void poll(uint32_t nowMs) {
    static uint32_t lastMs = 0;
    if (!enabled || nowMs - lastMs < 150 || C3_TRACE_ROOM() < 64) {
        return;
    }
    lastMs = nowMs;
    const uint32_t rgb = grb.load();
    C3_TRACE(Serial.printf("@EMBER 1 %lu %lu %lu %.1f %u %u %u\n",
        (unsigned long)nowMs, (unsigned long)writes.load(), (unsigned long)errors.load(),
        audio::mad(), unsigned((rgb >> 8) & 255), unsigned(rgb >> 16), unsigned(rgb & 255)));
}
} // namespace benchOutput
#endif
