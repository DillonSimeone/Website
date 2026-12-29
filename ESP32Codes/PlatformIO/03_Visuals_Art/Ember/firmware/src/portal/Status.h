#pragma once

static void pushSensors(bool force = false);

static bool wsHasReadyClient() {
    return ws.count() > 0;
}

static void wsBroadcastText(const String& out) {
    if (!settings.portalEnabled) return;
    if (ws.count() == 0) return;
    if (g_wsMu && xSemaphoreTake(g_wsMu, pdMS_TO_TICKS(50)) != pdTRUE) return;
    ws.textAll(out);
    if (g_wsMu) xSemaphoreGive(g_wsMu);
}

static void wsReplyClient(AsyncWebSocketClient* client, const String& out) {
    if (!client) return;
    if (g_wsMu && xSemaphoreTake(g_wsMu, pdMS_TO_TICKS(50)) != pdTRUE) return;
    if (client->status() == WS_CONNECTED && !client->queueIsFull()) {
        client->text(out);
    }
    if (g_wsMu) xSemaphoreGive(g_wsMu);
}

static void buildSensorsJson(JsonDocument& doc, bool includeStatus, bool resetMadPeak) {
    doc["type"]       = "sensors";
    doc["fps"]        = (int)roundf(g_fps);
    doc["gate"]       = roundf(g_gateEnvelope * 100.0f) / 100.0f;
    doc["gateActive"] = (bool)g_gateActive;
    if (settings.autoCycle) {
        int32_t interval = cycleIntervalMs();
        int32_t elapsed  = (int32_t)(millis() - g_lastCycleMs);
        int32_t rem      = interval - elapsed;
        if (rem < 0) rem = 0;
        doc["cycleRem"] = rem;
    } else {
        doc["cycleRem"] = -1;
    }
    doc["cycleCount"] = (uint32_t)g_cycleCount;

    if (settings.micSource != 0) {
        audio::Snap s;
        audio::getSnap(s, resetMadPeak);
        doc["vu"]    = roundf(s.vu * 100.0f) / 100.0f;
        doc["peak"]  = roundf(s.peak * 100.0f) / 100.0f;
        doc["pitch"] = roundf(s.pitch * 100.0f) / 100.0f;
        doc["beat"]  = roundf(s.beat * 100.0f) / 100.0f;
        doc["mad"]   = (int)roundf(s.madPeak);
        JsonArray a = doc["bands"].to<JsonArray>();
        for (int i = 0; i < audio::BAND_COUNT; i++) {
            a.add((int)roundf(s.bands[i] * 100.0f));
        }
    } else {
        doc["mad"] = 0;
    }

    if (includeStatus) {
        if (g_stateMu && xSemaphoreTake(g_stateMu, portMAX_DELAY) != pdTRUE) {
            return;
        }
        doc["name"]  = g_currentName;
        doc["error"] = !g_lastError.isEmpty() ? g_lastError : g_audioError;
        doc["count"] = settings.pixelCount;
        int idx = constrain(g_showcaseIdx, 0, kShowcaseCount - 1);
        PatternTune tuneSnap = tunes[idx];
        if (g_stateMu) xSemaphoreGive(g_stateMu);
        doc["pin"]       = settings.pixelPin;
        doc["bright"]    = settings.brightness;
        doc["micSrc"]    = settings.micSource;
        doc["ringSpeed"] = settings.ringSpeed;
    doc["speedBoost"] = settings.speedBoost;
    doc["ringWidth"] = settings.ringWidth;
    doc["ringGap"] = settings.ringGap;
    doc["ringFade"] = settings.ringFade;
    doc["ringRange"] = settings.ringRange;
    doc["rippleThreshold"] = settings.rippleThreshold;
    doc["volumeBrightness"] = settings.volumeBrightness;
    doc["tuneName"]=kShowcasePatterns[idx].name;
    tuneSnap.write(doc["tuneValues"].to<JsonArray>());
    doc["micGain"]   = settings.micGain;
        doc["micSmooth"] = settings.micSmoothing;
        doc["gateEn"]    = settings.audioGateEnabled;
        doc["gateThresh"]= settings.gateThreshold;
        doc["autoCycle"] = settings.autoCycle;
        doc["cycleSec"]  = settings.cycleSeconds;
#ifdef EMBER_AUDIO
        doc["audioBuild"] = true;
#else
        doc["audioBuild"] = false;
#endif
    }
}

static void sendStatus(AsyncWebSocketClient* c) {
    JsonDocument resp;
    resp["type"]      = "status";
    if (g_stateMu && xSemaphoreTake(g_stateMu, portMAX_DELAY) != pdTRUE) {
        return;
    }
    resp["name"]      = g_currentName;
    resp["error"]     = !g_lastError.isEmpty() ? g_lastError : g_audioError;
    int pxCount       = settings.pixelCount;
    int idx           = constrain(g_showcaseIdx, 0, kShowcaseCount - 1);
    PatternTune tuneSnap = tunes[idx];
    if (g_stateMu) xSemaphoreGive(g_stateMu);
    resp["fps"]       = (float)g_fps;
    resp["count"]     = pxCount;
    resp["pin"]       = settings.pixelPin;
    resp["bright"]    = settings.brightness;
    resp["micSrc"]    = settings.micSource;
#ifdef EMBER_C6
    resp["c6"] = true;
#endif
    resp["micBCLK"]   = settings.micBCLK;
    resp["micWS"]     = settings.micWS;
    resp["micData"]   = settings.micData;
    resp["micADC"]    = settings.micADCPin;
    resp["micGnd"]    = settings.micGndPin;
    resp["ringSpeed"] = settings.ringSpeed;
    resp["speedBoost"] = settings.speedBoost;
    resp["ringWidth"] = settings.ringWidth;
    resp["ringGap"] = settings.ringGap;
    resp["ringFade"] = settings.ringFade;
    resp["ringRange"] = settings.ringRange;
    resp["rippleThreshold"] = settings.rippleThreshold;
    resp["volumeBrightness"] = settings.volumeBrightness;
    resp["tuneName"]=kShowcasePatterns[idx].name;
    tuneSnap.write(resp["tuneValues"].to<JsonArray>());
    resp["micGain"]   = settings.micGain;
    resp["micSmooth"] = settings.micSmoothing;
    resp["gateEn"]    = settings.audioGateEnabled;
    resp["gateThresh"]= settings.gateThreshold;
    resp["autoCycle"] = settings.autoCycle;
    resp["cycleSec"]  = settings.cycleSeconds;
    resp["gate"]      = (float)g_gateEnvelope;
    resp["gateActive"]= (bool)g_gateActive;
    resp["mad"]       = (float)audio::mad();
    resp["apSSID"]    = settings.apSSID;
    resp["hostname"]  = settings.hostname;
    resp["wifiSSID"]  = settings.wifiSSID;
    resp["apMode"]    = g_apMode;
#ifdef EMBER_AUDIO
    resp["audioBuild"] = true;
#else
    resp["audioBuild"] = false;
#endif
    String out; serializeJson(resp, out);
    if (c) {
        wsReplyClient(c, out);
    } else {
        wsBroadcastText(out);
    }
}
