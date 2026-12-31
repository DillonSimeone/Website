#include <SettingsPublish.h>
#include <WriteWindow.h>
#include <StorageSchema.h>
#include "RuntimeStore.h"
#if defined(CONFIG_IDF_TARGET_ESP32C3)
#include <Rejuvenation.h>
#endif
#include "PatternRegistry.h"
#include <LittleFS.h>
#include <ArduinoJson.h>
#include <cstring>
#ifndef HAXEL_HOST_TEST
#include <freertos/FreeRTOS.h>
#include <freertos/semphr.h>
#endif

namespace haxel::core {

static constexpr const char* kRuntimePath    = "/runtime.json";
static constexpr const char* kRuntimeTmpPath = "/runtime.json.tmp";

static constexpr uint8_t runtimeVersion = 1;
static bool runtimeBlocked = false;
static bool            sDirty = false;
static uint32_t        sDirtyMs = 0;
static RuntimeSnapshot sPending{};
static settingsPublish::WriteWindow runtimeWrites;
#ifndef HAXEL_HOST_TEST
static SemaphoreHandle_t sRuntimeMux = nullptr;
static void lockRuntime_() {
    if (!sRuntimeMux) {
        static portMUX_TYPE initMux = portMUX_INITIALIZER_UNLOCKED;
        portENTER_CRITICAL(&initMux);
        if (!sRuntimeMux) sRuntimeMux = xSemaphoreCreateMutex();
        portEXIT_CRITICAL(&initMux);
    }
    if (sRuntimeMux) xSemaphoreTake(sRuntimeMux, portMAX_DELAY);
}
static void unlockRuntime_() {
    if (sRuntimeMux) xSemaphoreGive(sRuntimeMux);
}
#else
static inline void lockRuntime_() {}
static inline void unlockRuntime_() {}
#endif

static void snapshotFromState_(const StagedState& s, RuntimeSnapshot& out) {
    out.on = s.on;
    out.mute = s.mute;
    out.intensity = s.intensity;
    out.speed = s.speed;
    out.freq = s.freq;
    out.startupFloor = s.startupFloor;
    out.audioReactive = s.audioReactive;
    out.numBins = (s.numBins < 1) ? 1 : (s.numBins > 5 ? 5 : s.numBins);
    for (int i = 0; i < 4; ++i) {
        uint8_t d = s.dividers[i];
        if (d < 1) d = 1;
        if (d > 31) d = 31;
        out.dividers[i] = d;
    }
    for (int i = 0; i < 5; ++i) {
        strncpy(out.binPatterns[i], s.binPatterns[i], sizeof(out.binPatterns[i]) - 1);
        out.binPatterns[i][sizeof(out.binPatterns[i]) - 1] = '\0';
    }
    if (!PatternRegistry::instance().copyIdIfValid(s.pattern, out.patternId, sizeof(out.patternId))) {
        strncpy(out.patternId, "Heartbeat", sizeof(out.patternId) - 1);
        out.patternId[sizeof(out.patternId) - 1] = '\0';
    }
}

#if defined(CONFIG_IDF_TARGET_ESP32C3)
static RTC_NOINIT_ATTR rejuvenation::Record<RuntimeSnapshot> memory;
static rejuvenation::Controller<RuntimeSnapshot> controller(memory, 0x48415801);

bool resumeIdle(RuntimeSnapshot& out) {
    return controller.begin(out) && !out.on;
}

void serviceReboot(bool busy, Engine& engine) {
    lockRuntime_();
    const bool pending = sDirty || runtimeBlocked;
    unlockRuntime_();
    if (!controller.ready(busy || pending)) {
        return;
    }
    StagedState state;
    engine.copyState(state);
    if (!state.on && engine.state() == EngineState::IDLE) {
        RuntimeSnapshot snapshot;
        snapshotFromState_(state, snapshot);
        controller.restart(snapshot);
    }
}
#endif

bool loadRuntime(RuntimeSnapshot& out) {
    File f = LittleFS.open(kRuntimePath, "r");
    if (!f) {
        runtimeBlocked = LittleFS.exists(kRuntimePath);
        out.on = !runtimeBlocked;
        return false;
    }
    JsonDocument doc;
    DeserializationError err = deserializeJson(doc, f);
    f.close();
    runtimeBlocked = err || !storageSchema::accepts<JsonObjectConst>(doc, runtimeVersion);
    if (runtimeBlocked) {
        out.on = false;
        log_e("runtime.json invalid or unsupported (%s)", err.c_str());
        return false;
    }

    out.on = doc["on"] | true;
    out.mute = doc["mute"] | false;
    out.intensity = doc["intensity"] | 0.6f;
    out.speed = doc["speed"] | 1.0f;
    out.freq = doc["freq"] | 150.0f;
    out.startupFloor = doc["startupFloor"] | 0.35f;
    out.audioReactive = doc["audioReactive"] | false;
    int nb = doc["numBins"] | 3;
    if (nb < 1) nb = 1;
    if (nb > 5) nb = 5;
    out.numBins = (uint8_t)nb;
    const char* pid = doc["pattern"] | "Heartbeat";
    strncpy(out.patternId, pid, sizeof(out.patternId) - 1);
    out.patternId[sizeof(out.patternId) - 1] = '\0';

    if (JsonArrayConst divs = doc["dividers"].as<JsonArrayConst>()) {
        int i = 0;
        for (JsonVariantConst v : divs) {
            if (i < 4) {
                int d = v.as<int>();
                if (d < 1) d = 1;
                if (d > 31) d = 31;
                out.dividers[i++] = (uint8_t)d;
            }
        }
    }
    if (JsonArrayConst bins = doc["binPatterns"].as<JsonArrayConst>()) {
        int i = 0;
        for (JsonVariantConst v : bins) {
            if (i < 5) {
                const char* b = v.as<const char*>();
                if (!b) b = "none";
                strncpy(out.binPatterns[i], b, sizeof(out.binPatterns[i]) - 1);
                out.binPatterns[i][sizeof(out.binPatterns[i]) - 1] = '\0';
                i++;
            }
        }
    }
    return true;
}

bool saveRuntime(const RuntimeSnapshot& in) {
    JsonDocument doc;
    if (runtimeBlocked) {
        return false;
    }
    doc[storageSchema::key] = runtimeVersion;
    doc["on"] = in.on;
    doc["mute"] = in.mute;
    doc["intensity"] = in.intensity;
    doc["speed"] = in.speed;
    doc["freq"] = in.freq;
    doc["startupFloor"] = in.startupFloor;
    doc["audioReactive"] = in.audioReactive;
    doc["pattern"] = in.patternId;
    doc["numBins"] = in.numBins;
    auto divs = doc["dividers"].to<JsonArray>();
    for (int i = 0; i < in.numBins - 1 && i < 4; ++i) divs.add(in.dividers[i]);
    auto bins = doc["binPatterns"].to<JsonArray>();
    for (int i = 0; i < in.numBins && i < 5; ++i) bins.add(in.binPatterns[i]);

    String serialized;
    if (doc.overflowed() || serializeJson(doc, serialized) != measureJson(doc)) {
        return false;
    }
    static String sLastSaved;
    if (serialized == sLastSaved) return true;

    if (!settingsPublish::saveText(LittleFS, kRuntimeTmpPath, kRuntimePath, serialized)) {
        return false;
    }
    sLastSaved = serialized;
    return true;
}

void markRuntimeDirty(const StagedState& s) {
    lockRuntime_();
    snapshotFromState_(s, sPending);
    sDirty = true;
    sDirtyMs = millis();
    unlockRuntime_();
}

static void flushPending(bool force) {
    RuntimeSnapshot snap;
    lockRuntime_();
    const uint32_t nowMs = millis();
    if (!sDirty || (!force && uint32_t(nowMs - sDirtyMs) < 1000u) ||
        !runtimeWrites.claim(nowMs, force)) {
        unlockRuntime_();
        return;
    }
    snap = sPending;
    sDirty = false;
    unlockRuntime_();

    if (!saveRuntime(snap)) {
        lockRuntime_();
        // A newer edit may have arrived during the write. Keep that snapshot.
        if (!sDirty && !runtimeBlocked) {
            sDirty = true;
            sDirtyMs = millis();
        }
        unlockRuntime_();
        log_e("runtime.json save failed");
    }
}

void flushRuntimeIfDirty() {
    flushPending(false);
}

void flushRuntimeNow() {
    flushPending(true);
}

} // namespace haxel::core
