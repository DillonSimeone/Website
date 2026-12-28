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
#include "AudioEngine.h"
#include "Renderer.h"
#include "SettingsStore.h"
#include "WebPortal.h"

void setup() {
    Serial.begin(115200);
#if ARDUINO_USB_CDC_ON_BOOT
    Serial.setTxTimeoutMs(0);
#endif
    delay(300);
    Serial.printf("Boot reset_reason=%d\n", (int)esp_reset_reason());

    g_progMu   = xSemaphoreCreateMutex();
    g_rmtAdcMu = xSemaphoreCreateMutex();
    g_stateMu  = xSemaphoreCreateMutex();
    g_fsMu     = xSemaphoreCreateMutex();
    g_wsMu     = xSemaphoreCreateMutex();

    if (!LittleFS.begin(true)) Serial.println("LittleFS mount failed");
    if (!LittleFS.exists("/patterns")) LittleFS.mkdir("/patterns");

    const int sunIndex=findShowcaseIndexByName("Bass Sun");
    if (sunIndex>=0) tunes[sunIndex].threshold=1000;
    loadSettings();
    initBrownoutGuard();
    if (settings.cpuMHz!=ESP.getCpuFreqMHz() && !setCpuFrequencyMhz(settings.cpuMHz))
        Serial.println("Clock request rejected, using boot frequency");
    initFastLED();

    // Load active pattern or fallback to default
    bool loadedActive = false;
    String bootSrc, bootName = "Untitled";
    if (g_fsMu) xSemaphoreTake(g_fsMu, portMAX_DELAY);
    if (LittleFS.exists("/active.wfl")) {
        File f = LittleFS.open("/active.wfl", "r");
        if (f) {
            bootSrc = f.readString();
            f.close();
            if (LittleFS.exists("/active_name.txt")) {
                File fn = LittleFS.open("/active_name.txt", "r");
                if (fn) { bootName = fn.readString(); fn.close(); }
            }
        }
    }
    if (g_fsMu) xSemaphoreGive(g_fsMu);
    if (!bootSrc.isEmpty()) {
        String err;
        if (recompile(bootSrc, err)) {
            g_currentSource = bootSrc;
            g_currentName   = bootName;
            g_lastError     = "";
            loadedActive = true;
        }
    }

    if (!loadedActive) {
        const char* defaultSrc = kShowcasePatterns[bootPattern].code;
        String err;
        recompile(defaultSrc, err);
        g_currentSource = defaultSrc;
        g_currentName   = kShowcasePatterns[bootPattern].name;
        g_lastError     = err;
    }
    {
        int bootIdx = findShowcaseIndexByName(g_currentName);
        g_showcaseIdx = (bootIdx >= 0) ? bootIdx : 0;
    }

    Serial.printf("Startup %s pixels=%d GPIO=%d/%d/%d I2S BCLK=%d WS=%d DATA=%d SEL=%d\n",
                  g_currentName.c_str(), settings.pixelCount, settings.pixelPin, settings.mirrorA,
                  settings.mirrorB, settings.micBCLK, settings.micWS, settings.micData, settings.micSel);
    if (g_currentName == "Cymatic Cube")
        Serial.println(settings.micSource ? "Cube: audio reactive" : "Cube: rhythm mode, mic off");
    // Bring up Wi-Fi AP after registering HTTP/WS handlers below so port 80 & DNS are ready immediately.
    if (settings.wifiEnabled) setupWiFi();
    else WiFi.mode(WIFI_OFF);
    if (settings.portalEnabled) startPortal();
    if (settings.wifiEnabled) setupMDNS();



    xTaskCreatePinnedToCore(renderTask, "render", 6144, nullptr, 2, nullptr, 0);

    audio::start();
    startBrownoutRamp();

    g_lastCycleMs = millis();
#ifdef EMBER_AUDIO
    Serial.printf("Ember-Audio ready (reset_reason=%d)\n", (int)esp_reset_reason());
#else
    Serial.printf("Ember ready (reset_reason=%d)\n", (int)esp_reset_reason());
#endif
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
