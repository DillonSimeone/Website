#pragma once

struct RingControl {
    const char* key;
    int Settings::*member;
    int fallback;
    int minimum;
    int maximum;
};

static bool applyRingControl(const String& action, JsonDocument& doc) {
    static const RingControl controls[] = {
        {"ringSpeed", &Settings::ringSpeed, 47, 15, 150},
        {"speedBoost", &Settings::speedBoost, 180, 0, 300},
        {"ringWidth", &Settings::ringWidth, 100, 40, 200},
        {"ringGap", &Settings::ringGap, 720, 180, 1800},
        {"ringFade", &Settings::ringFade, 35, 0, 100},
        {"ringRange", &Settings::ringRange, 6000, 500, 12000},
        {"rippleThreshold", &Settings::rippleThreshold, 1250, 100, 15000},
    };
    for (const auto& control : controls) {
        if (action == control.key) {
            const int value = doc["value"] | control.fallback;
            settings.*(control.member) = constrain(value, control.minimum, control.maximum);
            markSettingsDirty();
            g_broadcastStatus = true;
            return true;
        }
    }
    return false;
}

static void handleSocketSettings(AsyncWebSocketClient* client, const String& action, JsonDocument& doc) {
    if (action == "brightness") {
        setPortalBrightness(doc["value"] | 128);
    } else if (action == "gateSet") {
        setPortalGate(
            doc["enabled"].is<bool>() ? doc["enabled"].as<bool>() : settings.audioGateEnabled,
            doc["thresh"].is<int>() ? doc["thresh"].as<int>() : settings.gateThreshold,
            doc["autoCycle"].is<bool>() ? doc["autoCycle"].as<bool>() : settings.autoCycle,
            doc["cycleSec"].is<int>() ? doc["cycleSec"].as<int>() : settings.cycleSeconds);
    } else if (action == "count") {
        if (!setPortalCount(doc["value"] | boardContract::countDefault)) {
            wsReplyClient(client, "{\"type\":\"error\",\"error\":\"busy\"}");
        }
    }
    else if (action == "pin") {
        Settings nextSettings = getSettingsForEdit();
        int p = doc["value"] | 5;
        bool ok = validPin(p);
        if (ok && p != nextSettings.pixelPin) {
            flushActivePatternIfDirty();
            nextSettings.pixelPin = p;
            stageRebootWithSettings(nextSettings);
            wsReplyClient(client, "{\"type\":\"reboot\"}");
        }
    }
    else if (action == "micSrc") {
        Settings nextSettings = getSettingsForEdit();
        int s = doc["value"] | 0;
        if (s >= 0 && s <= 2 && s != nextSettings.micSource) {
            flushActivePatternIfDirty();
            nextSettings.micSource = s;
            stageRebootWithSettings(nextSettings);
            wsReplyClient(client, "{\"type\":\"reboot\"}");
        }
    }
    else if (action == "micPins") {
        Settings nextSettings = getSettingsForEdit();
        bool dirty = false;
        if (doc["src"].is<int>())  { int v = doc["src"];  if (v >= 0 && v <= 2)   { nextSettings.micSource = v; dirty = true; } }
        if (doc["bclk"].is<int>()) { int v = doc["bclk"]; if (validPin(v)) { nextSettings.micBCLK   = v; dirty = true; } }
        if (doc["ws"]  .is<int>()) { int v = doc["ws"];   if (validPin(v)) { nextSettings.micWS     = v; dirty = true; } }
        if (doc["data"].is<int>()) { int v = doc["data"]; if (validPin(v)) { nextSettings.micData   = v; dirty = true; } }
        if (doc["adc"] .is<int>()) { int v = doc["adc"];  if (v >= 0 && v <= 4)  { nextSettings.micADCPin = v; dirty = true; } }
        if (doc["gnd"] .is<int>()) { int v = doc["gnd"];  if (v == -1 || validPin(v)){ nextSettings.micGndPin = v; dirty = true; } }
        if (dirty) {
            flushActivePatternIfDirty();
            stageRebootWithSettings(nextSettings);
            wsReplyClient(client, "{\"type\":\"reboot\"}");
        }
    }
    else if (action == "wifiSet") {
        Settings nextSettings = getSettingsForEdit();
        if (doc["apSSID"].is<const char*>()) {
            char tmp[33];
            strlcpy(tmp, doc["apSSID"], sizeof(tmp));
            strlcpy(nextSettings.apSSID, tmp, sizeof(nextSettings.apSSID));
        }
        if (doc["hostname"].is<const char*>()) {
            const char* hn = doc["hostname"];
            if (hn[0] != '\0') strlcpy(nextSettings.hostname, hn, sizeof(nextSettings.hostname));
        }
#ifdef EMBER_AUDIO
        // Audio build stays AP-only.
        nextSettings.wifiSSID[0] = '\0';
        nextSettings.wifiPass[0] = '\0';
#else
        bool ssidChanged = false;
        if (doc["ssid"].is<const char*>()) {
            ssidChanged = strcmp(nextSettings.wifiSSID, doc["ssid"]) != 0;
            strlcpy(nextSettings.wifiSSID, doc["ssid"], sizeof(nextSettings.wifiSSID));
        }
        bool clearPass = doc["clearPass"] | false;
        if (nextSettings.wifiSSID[0] == '\0' || clearPass) {
            nextSettings.wifiPass[0] = '\0';
        } else if (doc["pass"].is<const char*>()) {
            const char* p = doc["pass"];
            if (ssidChanged || p[0] != '\0') {
                strlcpy(nextSettings.wifiPass, p, sizeof(nextSettings.wifiPass));
            }
        }
#endif
        flushActivePatternIfDirty();
        stageRebootWithSettings(nextSettings);
        wsReplyClient(client, "{\"type\":\"reboot\"}");
    }
    else if (action == "resetSettings") {
        flushActivePatternIfDirty();
        resetSettingsToDefaults();
        wsReplyClient(client, "{\"type\":\"reboot\"}");
    }
    else if (action == "volumeBrightness") {
        settings.volumeBrightness = doc["value"].as<bool>();
        markSettingsDirty();
        g_broadcastStatus = true;
    }
    else if (action=="tune") {
        int idx=findShowcaseIndexByName(doc["name"] | "");
        if (idx>=0) {
            if (g_stateMu && xSemaphoreTake(g_stateMu, portMAX_DELAY) != pdTRUE) {
                return;
            }
            tunes[idx].load(doc["values"].as<JsonArrayConst>());
            if(g_stateMu) xSemaphoreGive(g_stateMu);
            markSettingsDirty();
            g_broadcastStatus=true;
        }
    }
    else if (action == "micGain") {
        float g = doc["value"] | 1.0f;
        if (!std::isfinite(g)) g = 1.0f;
        g = constrain(g, 0.0f, 10.0f);
        settings.micGain = g;
        markSettingsDirty();
        g_broadcastStatus = true;
    }
    else if (action == "micSmooth") {
        float s = doc["value"] | 0.6f;
        if (!std::isfinite(s)) s = 0.6f;
        s = constrain(s, 0.0f, 0.95f);
        settings.micSmoothing = s;
        markSettingsDirty();
        g_broadcastStatus = true;
    }
    else if (action == "ping") {
        sendStatus(client);
    }
    else if (action == "poll") {
        g_forceSensorPush = true;
    }
    else {
        applyRingControl(action, doc);
    }
}
