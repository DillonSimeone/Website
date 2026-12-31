#pragma once
#include "SettingsPersistence.h"
#include <WriteWindow.h>

// Snapshot under the state mutex. Keep filesystem operations outside it.
static settingsPublish::WriteWindow settingsWrites;

static void commitSettings(bool dirtyOnly, bool force = false) {
    if (g_stateMu) {
        xSemaphoreTake(g_stateMu, portMAX_DELAY);
    }
    const uint32_t nowMs = millis();
    if (g_stagedReboot || (dirtyOnly && !g_settingsDirty) ||
        (dirtyOnly && !force && int32_t(nowMs - g_settingsChangedAtMs) < 250) ||
        !settingsWrites.claim(nowMs, force || !dirtyOnly)) {
        if (g_stateMu) {
            xSemaphoreGive(g_stateMu);
        }
        return;
    }
    g_settingsDirty = false;
    const Settings snapshot = settings;
    if (g_stateMu) {
        xSemaphoreGive(g_stateMu);
    }
    if (saveSettingsStruct(snapshot, false)) {
        return;
    }

    if (g_stateMu) {
        xSemaphoreTake(g_stateMu, portMAX_DELAY);
    }
    if (!g_stagedReboot && !g_settingsDirty) {
        // The loop uses a signed elapsed-time check. Back off on a full filesystem.
        constexpr uint32_t retryBackoffMs = 5000;
        g_settingsDirty = true;
        g_settingsChangedAtMs = millis() + retryBackoffMs;
    }
    if (g_stateMu) {
        xSemaphoreGive(g_stateMu);
    }
}

static void saveSettings() {
    commitSettings(false);
}

static void flushSettingsIfDirty() {
    commitSettings(true);
}

static void stageRebootWithSettings(const Settings& nextSettings) {
    if (g_stateMu) {
        xSemaphoreTake(g_stateMu, portMAX_DELAY);
    }
    const bool wasStaged = g_stagedReboot;
    const Settings previous = g_stagedSettings;
    g_stagedSettings = nextSettings;
    g_stagedReboot = true;
    if (g_stateMu) {
        xSemaphoreGive(g_stateMu);
    }

    const bool saved = saveSettingsStruct(nextSettings, true);
    if (g_stateMu) {
        xSemaphoreTake(g_stateMu, portMAX_DELAY);
    }
    if (saved) {
        g_settingsDirty = false;
        scheduleReboot(200);
    } else {
        g_stagedSettings = previous;
        g_stagedReboot = wasStaged;
    }
    if (g_stateMu) {
        xSemaphoreGive(g_stateMu);
    }
}
