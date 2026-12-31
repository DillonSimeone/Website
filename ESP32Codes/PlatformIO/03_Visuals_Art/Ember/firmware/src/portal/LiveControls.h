#include <FieldTrace.h>
#pragma once

// Shared HTTP and WebSocket mutations. Publish only after releasing g_stateMu.
static bool setPortalCount(long requested) {
    const int count = constrain(requested, boardContract::countMin, MAX_PIXELS);
    if (g_stateMu && xSemaphoreTake(g_stateMu, pdMS_TO_TICKS(50)) != pdTRUE) {
        return false;
    }
    const int previous = settings.pixelCount;
    if (previous != count) {
        settings.pixelCount = count;
        if (g_stagedReboot) {
            g_stagedSettings.pixelCount = count;
        }
        if (count < previous && previous > g_clearTailTo) {
            g_clearTailTo = previous;
        }
    }
    if (g_stateMu) {
        xSemaphoreGive(g_stateMu);
    }
    if (previous != count) {
        markSettingsDirty();
        g_broadcastStatus = true;
    }
    return true;
}

static void setPortalBrightness(long value) {
    settings.brightness = constrain(value, boardContract::brightnessMin, boardContract::brightnessMax);
    markSettingsDirty();
    g_broadcastStatus = true;
}

static void setPortalGate(bool enabled, long threshold, bool autoCycle, long seconds) {
    settings.audioGateEnabled = enabled;
    settings.gateThreshold = constrain(threshold, 200, 30000);
    if (autoCycle && !settings.autoCycle) {
        g_lastCycleMs = millis();
    }
    settings.autoCycle = autoCycle;
    settings.cycleSeconds = constrain(seconds, boardContract::cycleSecMin, boardContract::cycleSecMax);
    markSettingsDirty();
    g_broadcastStatus = true;
}

// Caller holds g_stateMu.
static void refreshShowcaseSelection() {
    const int index = findShowcaseIndexByName(g_currentName);
    if (index >= 0) {
        g_showcaseIdx = index;
    }
    g_lastCycleMs = millis();
}

static bool applyLiveCode(const String& code, const String& name, String& curName, String& err) {
    const bool ok = recompile(code, err);
    if (g_stateMu && xSemaphoreTake(g_stateMu, portMAX_DELAY) != pdTRUE) {
        err = "state busy";
        return false;
    }
    if (ok) {
        g_currentSource = code;
        if (!name.isEmpty() && name.length() <= 32) {
            g_currentName = name;
        }
        g_lastError = "";
    } else {
        g_lastError = err;
    }
    curName = g_currentName;
    refreshShowcaseSelection();
    if (g_stateMu) {
        xSemaphoreGive(g_stateMu);
    }
    if (ok) {
        markActiveDirty();
    }
    C3_TRACE(Serial.printf("[net] live name=\"%s\" ok=%d\n", curName.c_str(), ok ? 1 : 0));
    return ok;
}
