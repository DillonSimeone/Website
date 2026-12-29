#pragma once
#include "ActivePattern.h"

static bool bootDevice() {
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

    if (!g_progMu || !g_rmtAdcMu || !g_stateMu || !g_fsMu || !g_wsMu) {
        Serial.println("Startup mutex allocation failed");
        return false;
    }
    if (!LittleFS.begin(true)) {
        Serial.println("LittleFS mount failed");
        return false;
    }

    if (LittleFS.exists("/ember.tmp")) {
        LittleFS.remove("/ember.tmp");
    }
    const int sunIndex=findShowcaseIndexByName("Bass Sun");
    if (sunIndex>=0) tunes[sunIndex].threshold=1000;
    loadSettings();
    if (settingsBlocked || !initBrownoutGuard()) {
        Serial.println("Storage unavailable or unsupported, startup stopped");
        return false;
    }
    if (!LittleFS.exists("/patterns")) {
        LittleFS.mkdir("/patterns");
    }
    if (settings.cpuMHz!=ESP.getCpuFreqMHz() && !setCpuFrequencyMhz(settings.cpuMHz))
        Serial.println("Clock request rejected, using boot frequency");
    initFastLED();

    // Load active pattern or fallback to default
    bool loadedActive = false;
    String bootSrc, bootName = "Untitled";
    if (g_fsMu) xSemaphoreTake(g_fsMu, portMAX_DELAY);
    loadActivePattern(bootName, bootSrc);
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



    if (xTaskCreatePinnedToCore(renderTask, "render", 6144, nullptr, 2, nullptr, 0) != pdPASS) {
        Serial.println("Render task allocation failed");
        return false;
    }

    audio::start();
    startBrownoutRamp();

    g_lastCycleMs = millis();
#ifdef EMBER_AUDIO
    Serial.printf("Ember-Audio ready (reset_reason=%d)\n", (int)esp_reset_reason());
#else
    Serial.printf("Ember ready (reset_reason=%d)\n", (int)esp_reset_reason());
#endif
    return true;
}
