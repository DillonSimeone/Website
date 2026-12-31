#pragma once
#include <Rejuvenation.h>
#include <QuietPortal.h>
#include "RuntimeHealth.h"
#include <esp_timer.h>
#include <esp_task_wdt.h>
#include <esp_system.h>
#include <atomic>

namespace emberReboot {
static std::atomic<uint32_t> heartbeat{0};

static void checkProgress(void*) {
    static emberHealth::Monitor monitor;
    // ArduinoOTA.handle can own the loop for the entire transfer. Read its
    // progress callback directly so slow, active uploads remain protected.
    const uint32_t progress = g_otaInProgress ? g_otaLastActivityMs :
        heartbeat.load(std::memory_order_relaxed);
    if (monitor.stalled(millis(), progress)) {
        // A genuine stall must remain a fault in reset diagnostics.
        esp_system_abort("Ember runtime stalled");
    }
}

static bool startMonitor() {
    // The timer task cannot run when single-core FreeRTOS stops switching.
    // On the pinned C3 SDK the idle task is not subscribed by default.
    constexpr uint32_t schedulerTimeoutSeconds = 8;
    if (esp_task_wdt_init(schedulerTimeoutSeconds, true) != ESP_OK) {
        return false;
    }
    const TaskHandle_t idle = xTaskGetIdleTaskHandle();
    if (!idle || (esp_task_wdt_status(idle) != ESP_OK && esp_task_wdt_add(idle) != ESP_OK)) {
        return false;
    }
    esp_timer_create_args_t args{};
    args.name = "ember-progress";
    args.callback = checkProgress;
    esp_timer_handle_t timer = nullptr;
    if (esp_timer_create(&args, &timer) != ESP_OK) {
        return false;
    }
    if (esp_timer_start_periodic(timer, 1000000ULL) != ESP_OK) {
        esp_timer_delete(timer);
        return false;
    }
    return true;
}

struct Snapshot {
    int brightness;
    int showcase;
    char name[64];
    char custom[384];
};
static RTC_NOINIT_ATTR rejuvenation::Record<Snapshot> memory;
static rejuvenation::Controller<Snapshot> controller(memory, 0x454d4201);

static bool ready(bool busy) {
    rejuvenation::Policy policy;
    policy.ageMs = emberHealth::maintenanceMs;
    return controller.ready(busy, policy);
}

static void restore(String& name, String& code) {
    Snapshot state{};
    if (!controller.begin(state)) {
        return;
    }
    settings.brightness = constrain(state.brightness, boardContract::brightnessMin, boardContract::brightnessMax);
    if (state.showcase >= 0 && state.showcase < kShowcaseCount) {
        const auto& pattern = kShowcasePatterns[state.showcase];
        name = pattern.name;
        code = pattern.code;
    } else {
        name = state.name;
        code = state.custom;
    }
}

static void service() {
    heartbeat.store(renderedFrames.load(std::memory_order_relaxed), std::memory_order_relaxed);
    const bool busy = g_otaInProgress || g_pendingReboot || g_brownoutLockout ||
        g_settingsDirty || g_activeDirty || Update.isRunning() || rejuvenation::Observer::recent() ||
        (settings.micSource && audio::mad() >= settings.gateThreshold);
    if (busy) {
        ready(true);
        return;
    }
    static uint32_t lastMs = 0;
    const uint32_t now = millis();
    if (now - lastMs < 500) {
        return;
    }
    lastMs = now;
    if (xSemaphoreTake(g_wsMu, 0) != pdTRUE) {
        ready(true);
        return;
    }
    const bool connected = ws.count() != 0;
    xSemaphoreGive(g_wsMu);
    if (!ready(connected || (g_apMode && WiFi.softAPgetStationNum()))) {
        return;
    }
    if (xSemaphoreTake(g_stateMu, 0) != pdTRUE) {
        return;
    }
    Snapshot state{};
    state.brightness = settings.brightness;
    state.showcase = findShowcaseIndexByName(g_currentName);
    if (state.showcase < 0 || g_currentSource != kShowcasePatterns[state.showcase].code) {
        state.showcase = -1;
        if (g_currentName.length() >= sizeof(state.name) || g_currentSource.isEmpty() ||
                g_currentSource.length() >= sizeof(state.custom)) {
            xSemaphoreGive(g_stateMu);
            ready(true);
            return;
        }
        strlcpy(state.name, g_currentName.c_str(), sizeof(state.name));
        strlcpy(state.custom, g_currentSource.c_str(), sizeof(state.custom));
    }
    xSemaphoreGive(g_stateMu);
    if (!g_otaInProgress && !g_pendingReboot && !g_settingsDirty && !g_activeDirty &&
            !rejuvenation::Observer::recent()) {
        controller.restart(state);
    }
}
}
