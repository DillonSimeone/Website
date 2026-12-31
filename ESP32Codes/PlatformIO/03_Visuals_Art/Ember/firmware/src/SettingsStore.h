#include <FieldTrace.h>
#pragma once
#include "SettingsCommit.h"
#include "ActivePattern.h"

static Settings getSettingsForEdit() {
    if (g_stateMu) xSemaphoreTake(g_stateMu, portMAX_DELAY);
    Settings base = g_stagedReboot ? g_stagedSettings : settings;
    if (g_stateMu) xSemaphoreGive(g_stateMu);
    return base;
}

static void resetSettingsToDefaults() {
    // Stage into a local struct so active renderTask/audioTask buffers stay valid until reboot.
    Settings nextSettings{};
    uint8_t mac4 = 0, mac5 = 0;
    getDeviceMacSuffix(mac4, mac5);
#ifdef EMBER_AUDIO
    snprintf(nextSettings.apSSID, sizeof(nextSettings.apSSID), "Ember-Audio-%02X%02X", mac4, mac5);
    snprintf(nextSettings.hostname, sizeof(nextSettings.hostname), "ember-audio-%02x%02x", mac4, mac5);
#else
    snprintf(nextSettings.apSSID, sizeof(nextSettings.apSSID), "Ember-%02X%02X", mac4, mac5);
#endif
    stageRebootWithSettings(nextSettings);
}

static void markSettingsDirty() {
    if (g_stagedReboot) return;
    if (g_stateMu) xSemaphoreTake(g_stateMu, portMAX_DELAY);
    if (!g_stagedReboot) {
        g_settingsDirty = true;
        g_settingsChangedAtMs = millis();
    }
    if (g_stateMu) xSemaphoreGive(g_stateMu);
}

static void markActiveDirty() {
    g_activeDirty = true;
    g_activeChangedAtMs = millis();
}

static bool isValidPatternName(const String& name) {
    // ESP32 LittleFS max path length is 31 chars: "/patterns/" (10) + name + ".wfl" (4) -> <= 17
    if (name.isEmpty() || name.length() > 17) return false;
    if (name.indexOf('/') >= 0 || name.indexOf('\\') >= 0 || name.indexOf("..") >= 0) return false;
    return true;
}

static void loadPattern(const String& name) {
    if (!isValidPatternName(name)) {
        if (g_stateMu) xSemaphoreTake(g_stateMu, portMAX_DELAY);
        g_lastError = "invalid pattern name";
        if (g_stateMu) xSemaphoreGive(g_stateMu);
        return;
    }
    String path = "/patterns/" + name + ".wfl";
    String src;
    bool found = false;
    if (g_fsMu) xSemaphoreTake(g_fsMu, portMAX_DELAY);
    if (LittleFS.exists(path)) {
        File f = LittleFS.open(path, "r");
        if (f) {
            src = f.readString();
            f.close();
            found = true;
        }
    }
    if (g_fsMu) xSemaphoreGive(g_fsMu);
    if (!found) {
        if (g_stateMu) xSemaphoreTake(g_stateMu, portMAX_DELAY);
        g_lastError = "pattern not found";
        if (g_stateMu) xSemaphoreGive(g_stateMu);
        return;
    }

    String err;
    bool ok = recompile(src, err);
    if (g_stateMu) xSemaphoreTake(g_stateMu, portMAX_DELAY);
    if (ok) {
        g_currentSource = src;
        g_currentName   = name;
        g_lastError     = "";
    } else {
        g_lastError = err;
    }
    if (g_stateMu) xSemaphoreGive(g_stateMu);
}

static void savePattern(const String& name, const String& code) {
    if (!isValidPatternName(name)) return;
    if (g_fsMu) xSemaphoreTake(g_fsMu, portMAX_DELAY);
    if (!LittleFS.exists("/patterns")) LittleFS.mkdir("/patterns");
    String path = "/patterns/" + name + ".wfl";
    if (!writeFileAtomic(path, code)) {
        C3_TRACE(Serial.printf("Failed atomic write to %s\n", path.c_str()));
        if (g_fsMu) xSemaphoreGive(g_fsMu);
        return;
    }
    if (g_fsMu) xSemaphoreGive(g_fsMu);

    if (g_stateMu) xSemaphoreTake(g_stateMu, portMAX_DELAY);
    g_currentName = name;
    g_currentSource = code;
    if (g_stateMu) xSemaphoreGive(g_stateMu);
}

static void saveActivePattern(const String& name, const String& code) {
    g_activeDirty = false;
    if (g_fsMu) xSemaphoreTake(g_fsMu, portMAX_DELAY);
    if (!storeActivePattern(name, code)) {
        C3_TRACE(Serial.println("Active pattern save failed"));
        if (!activeBlocked) {
            g_activeChangedAtMs = millis();
            g_activeDirty = true;
        }
    }
    if (g_fsMu) xSemaphoreGive(g_fsMu);
}

static void flushActivePatternIfDirty() {
    if (!g_activeDirty) return;
    if (g_stateMu) xSemaphoreTake(g_stateMu, portMAX_DELAY);
    String name = g_currentName;
    String code = g_currentSource;
    if (g_stateMu) xSemaphoreGive(g_stateMu);
    saveActivePattern(name, code);
}

static String patternListJson() {
    JsonDocument doc;
    JsonArray arr = doc.to<JsonArray>();
    if (g_fsMu) xSemaphoreTake(g_fsMu, portMAX_DELAY);
    File root = LittleFS.open("/patterns");
    if (root && root.isDirectory()) {
        File file = root.openNextFile();
        while (file) {
            String name = file.name();
            if (name.endsWith(".wfl")) {
                name = name.substring(0, name.length() - 4);
                arr.add(name);
            }
            file.close();
            file = root.openNextFile();
        }
        root.close();
    }
    if (g_fsMu) xSemaphoreGive(g_fsMu);
    String out;
    serializeJson(doc, out);
    return out;
}
