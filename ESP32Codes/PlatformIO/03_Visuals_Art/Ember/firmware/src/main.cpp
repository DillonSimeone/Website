// Ember — ESP32-C3 firmware
// Stack-based bytecode VM, atomic program swap, FreeRTOS task isolation.
// See ARCHITECTURE.md for the design rationale.

#include <Arduino.h>
#include <WiFi.h>
#include <AsyncUDP.h>
#include <ESPAsyncWebServer.h>
#include <AsyncWebSocket.h>
#include <ESPmDNS.h>
#include <ArduinoOTA.h>
#include <Update.h>
#include <LittleFS.h>
#include <Preferences.h>
#include <ArduinoJson.h>
#include <FastLED.h>
#include <arduinoFFT.h>
#ifdef EMBER_C6
#include <driver/i2s_std.h>
#include <driver/gpio.h>
#include <esp32-hal-rmt.h>
#include <esp_rom_gpio.h>
#include <soc/gpio_reg.h>
#else
#include <driver/adc.h>
#include <driver/i2s.h>
#include <driver/rmt.h>
#endif
#include <atomic>
#include <vector>
#include <cstring>
#include <cmath>
#include <esp_wifi.h>

#include <WifiPortalLite.h>
#include "AppState.h"
#include "VmEngine.h"
#include "vm/LiveProgram.h"
#include "AudioEngine.h"
#include "Renderer.h"
#include "SettingsStore.h"
#include "WebPortal.h"

#include "Boot.h"

static bool bootReady = false;

void setup() {
    bootReady = bootDevice();
}

// Broadcast sensor, MAD, & audio gate data to all WS clients at ~6.6Hz (~150ms cadence).
// Uses zero-copy ws.textAll() with compact integer representations to guarantee reliable delivery.
static unsigned long g_lastSensorPush = 0;
static void pushSensors(bool force) {
    if (!wsHasReadyClient()) return;

    unsigned long now = millis();
    if (!force && (int32_t)(now - g_lastSensorPush) < 150) return;
    g_lastSensorPush = now;

    JsonDocument doc;
    buildSensorsJson(doc, false, true);

    String out;
    serializeJson(doc, out);
    wsBroadcastText(out);
}

static void serviceAutoCycle(unsigned long now) {
    if (!settings.autoCycle) return;
    // Advance showcase pattern according to configured cycleSeconds (signed diff immune to AsyncTCP preemption)
    int32_t interval = cycleIntervalMs();
    if ((int32_t)(now - g_lastCycleMs) < interval) return;

    int nextIdx = 0;
    if (g_stateMu) xSemaphoreTake(g_stateMu, portMAX_DELAY);
    g_lastCycleMs = now;
    if (!playlist.empty()) {
        size_t i = 0;
        while (i < playlist.size() && playlist[i] != g_showcaseIdx) ++i;
        g_showcaseIdx = playlist[i == playlist.size() ? 0 : (i+1) % playlist.size()];
    } else g_showcaseIdx = (g_showcaseIdx + 1) % kShowcaseCount;
    if (playlist.empty() && kShowcaseCount > 1 && g_currentName == kShowcasePatterns[g_showcaseIdx].name) {
        g_showcaseIdx = (g_showcaseIdx + 1) % kShowcaseCount;
    }
    nextIdx = g_showcaseIdx;
    if (g_stateMu) xSemaphoreGive(g_stateMu);

    const auto& pat = kShowcasePatterns[nextIdx];
    String err;
    if (recompile(pat.code, err)) {
        g_cycleCount = g_cycleCount + 1;
        if (Serial.availableForWrite() >= 64) {
            Serial.printf("autocycle -> %s (#%d)\n", pat.name, nextIdx);
        }
        if (g_stateMu) xSemaphoreTake(g_stateMu, portMAX_DELAY);
        g_currentName   = pat.name;
        g_currentSource = pat.code;
        g_lastError     = "";
        if (g_stateMu) xSemaphoreGive(g_stateMu);

        JsonDocument resp;
        resp["type"]  = "loaded";
        resp["name"]  = pat.name;
        resp["code"]  = pat.code;
        resp["error"] = "";
        resp["auto"]  = true;
        String out; serializeJson(resp, out);
        wsBroadcastText(out);
    } else {
        if (g_stateMu) xSemaphoreTake(g_stateMu, portMAX_DELAY);
        g_lastError = "autocycle (" + String(pat.name) + "): " + err;
        if (g_stateMu) xSemaphoreGive(g_stateMu);
    }
}

void loop() {
    if (!bootReady) {
        delay(1000);
        return;
    }
    unsigned long now = millis();
    if (g_pendingReboot && (int32_t)(now - g_rebootAtMs) >= 0) {
        g_otaInProgress = true; // Pause renderTask/audioTask during shutdown
        flushActivePatternIfDirty();
        flushSettingsIfDirty();
        delay(40);
        // Never call HWCDC Serial.flush(): it loops forever with no USB-CDC host attached.
        ESP.restart();
    }
    if (settings.wifiEnabled) {
        serviceWiFiReconnect(now);
        ArduinoOTA.handle();
    }
    if (settings.portalEnabled) {
        if (!g_wsMu || xSemaphoreTake(g_wsMu, pdMS_TO_TICKS(10)) == pdTRUE) {
            ws.cleanupClients(4);
            if (g_wsMu) xSemaphoreGive(g_wsMu);
        }
    }

    if (g_otaInProgress) {
        // Watchdog: recover from stalled/aborted OTA transfers after 30s of inactivity.
        if (!g_pendingReboot && (int32_t)(millis() - g_otaLastActivityMs) >= 30000) {
            Serial.println("OTA watchdog timeout: restoring normal tasks");
            if (Update.isRunning()) Update.abort();
            g_otaUploadSeen = false;
            g_otaUploadFinished = false;
            g_otaOwner = nullptr;
            g_otaInProgress = false;
        }
    } else {
        serviceBrownoutGuard(now);
        serviceAutoCycle(millis());
        if (g_broadcastStatus) {
            g_broadcastStatus = false;
            sendStatus(nullptr);
        }
        if (g_broadcastPatterns) {
            g_broadcastPatterns = false;
            String plist = String("{\"type\":\"patterns\",\"list\":") + patternListJson() + "}";
            wsBroadcastText(plist);
        }
        bool forcePush = g_forceSensorPush;
        g_forceSensorPush = false;
        if (settings.portalEnabled) pushSensors(forcePush);

        if (g_settingsDirty && (int32_t)(millis() - g_settingsChangedAtMs) >= 250) {
            flushSettingsIfDirty();
        }
        if (g_activeDirty && (int32_t)(millis() - g_activeChangedAtMs) >= 3500) {
            flushActivePatternIfDirty();
        }
    }
    delay(20);
}
