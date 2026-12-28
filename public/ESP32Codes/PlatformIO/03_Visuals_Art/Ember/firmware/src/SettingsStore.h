#pragma once
// ─── Persistence ─────────────────────────────────────────────────────────────
static void loadSettings() {
    if (g_fsMu) xSemaphoreTake(g_fsMu, portMAX_DELAY);
    if (LittleFS.exists("/settings.json")) {
        File f = LittleFS.open("/settings.json", "r");
        if (f) {
            JsonDocument doc;
            if (deserializeJson(doc, f) == DeserializationError::Ok) {
                for (int i=0;i<kShowcaseCount;i++)
                    tunes[i].load(doc["tunes"][kShowcasePatterns[i].name].as<JsonArrayConst>());
                settings.cpuMHz=(doc["cpuMHz"] | 160)==80?80:160;
                settings.statsMs=constrain((doc["statsMs"] | 1000),500,5000);
                settings.mirrorA = doc["mirrorA"] | -1;
                settings.mirrorB = doc["mirrorB"] | -1;
                settings.micSel = doc["micSel"] | -1;
                settings.pixelPin         = doc["pin"]        | settings.pixelPin;
                settings.pixelCount       = doc["count"]      | settings.pixelCount;
                settings.brightness       = doc["brightness"] | settings.brightness;
                strlcpy(settings.hostname, doc["hostname"] | settings.hostname, sizeof(settings.hostname));
                strlcpy(settings.wifiSSID, doc["ssid"]     | settings.wifiSSID, sizeof(settings.wifiSSID));
                strlcpy(settings.wifiPass, doc["pass"]     | settings.wifiPass, sizeof(settings.wifiPass));
                strlcpy(settings.apSSID,   doc["apSSID"]   | settings.apSSID,   sizeof(settings.apSSID));
                settings.micSource        = doc["micSrc"]     | settings.micSource;
                settings.micBCLK          = doc["micBCLK"]    | settings.micBCLK;
                settings.micWS            = doc["micWS"]      | settings.micWS;
                settings.micData          = doc["micData"]    | settings.micData;
                settings.micADCPin        = doc["micADC"]     | settings.micADCPin;
                settings.micGndPin        = doc["micGnd"]     | settings.micGndPin;
                settings.volumeBrightness = doc["volumeBrightness"] | true;
                settings.ringSpeed = constrain((doc["ringSpeed"] | 47),15,150);
                settings.speedBoost = constrain((doc["speedBoost"] | 180),0,300);
                settings.ringWidth = constrain((doc["ringWidth"] | 100),40,200);
                settings.ringGap = constrain((doc["ringGap"] | 720),180,1800);
                settings.ringFade = constrain((doc["ringFade"] | 35),0,100);
                settings.ringRange = constrain((doc["ringRange"] | 6000),500,12000);
                settings.rippleThreshold = constrain((doc["rippleThreshold"] | 1250),100,15000);
                settings.micGain          = doc["micGain"]    | settings.micGain;
                settings.micSmoothing     = doc["micSmooth"]  | settings.micSmoothing;
                settings.audioGateEnabled = doc["gateEn"]     | settings.audioGateEnabled;
                settings.gateThreshold    = doc["gateThresh"] | settings.gateThreshold;
                settings.wifiEnabled = doc["wifiEnabled"] | true;
                settings.portalEnabled = settings.wifiEnabled && (doc["portalEnabled"] | true);
                settings.captive = settings.portalEnabled && (doc["captive"] | true);
                settings.localControl = doc["localControl"] | false;
                settings.powerCap = doc["powerCap"] | true;
                settings.autoCycle        = doc["autoCycle"]  | settings.autoCycle;
                int startup = findShowcaseIndexByName(doc["startup"] | "");
                if (startup >= 0) bootPattern = startup;
                size_t rawIdx = 0;
                for (JsonVariantConst item : doc["playlist"].as<JsonArrayConst>()) {
                    int idx = findShowcaseIndexByName(item | "");
                    if (idx >= 0) {
                        int seconds = doc["durations"][rawIdx] | 0;
                        if (seconds>=5 && seconds<=600) durationSec[idx]=seconds;
                        playlist.push_back(idx);
                    }
                    ++rawIdx;
                }
                settings.cycleSeconds     = doc["cycleSec"]   | settings.cycleSeconds;
            }
            f.close();
        }
    }
    if (g_fsMu) xSemaphoreGive(g_fsMu);

    // Clamp loaded values to valid runtime ranges in case settings.json was edited or corrupted.
    if (!validPin(settings.pixelPin)) settings.pixelPin = 5;
    settings.pixelCount       = constrain(settings.pixelCount, 1, MAX_PIXELS);
    settings.brightness       = constrain(settings.brightness, 0, 255);
    settings.apSSID[sizeof(settings.apSSID)-1]       = '\0';
    settings.micSource        = constrain(settings.micSource, 0, 2);
    for (int* pin : {&settings.mirrorA, &settings.mirrorB}) {
        if (!validPin(*pin) || *pin == settings.pixelPin) *pin = -1;
    }
    if (settings.mirrorA == settings.mirrorB) settings.mirrorB = -1;
    for (int* pin : {&settings.micBCLK, &settings.micWS, &settings.micData, &settings.micSel, &settings.micGndPin}) {
        if (*pin != -1 && !validPin(*pin)) *pin = -1;
    }
    settings.micADCPin        = constrain(settings.micADCPin, 0, 4);
    settings.micGain          = std::isfinite(settings.micGain) ? constrain(settings.micGain, 0.0f, 10.0f) : 1.0f;
    settings.micSmoothing     = std::isfinite(settings.micSmoothing) ? constrain(settings.micSmoothing, 0.0f, 0.95f) : 0.6f;
    settings.gateThreshold    = constrain(settings.gateThreshold, 200, 30000);
    settings.cycleSeconds     = constrain(settings.cycleSeconds, 5, 600);
}

static bool writeFileAtomic(const String& path, const String& content) {
    // Fixed short temp path stays well under ESP32 LittleFS's 31-char limit.
    static const char* kTmpPath = "/ember.tmp";
    File f = LittleFS.open(kTmpPath, "w");
    if (!f) return false;
    size_t written = f.print(content);
    f.flush();
    f.close();
    if (written != content.length()) {
        LittleFS.remove(kTmpPath);
        return false;
    }
    if (!LittleFS.rename(kTmpPath, path)) {
        if (LittleFS.exists(path)) LittleFS.remove(path);
        if (!LittleFS.rename(kTmpPath, path)) {
            LittleFS.remove(kTmpPath);
            return false;
        }
    }
    return true;
}

static void saveSettingsStruct(const Settings& s) {
    JsonDocument doc;
    if (g_stateMu) xSemaphoreTake(g_stateMu, portMAX_DELAY);
    for (int i=0;i<kShowcaseCount;i++) if(tunes[i].changed)
        tunes[i].write(doc["tunes"][kShowcasePatterns[i].name].to<JsonArray>());
    if (g_stateMu) xSemaphoreGive(g_stateMu);
    doc["cpuMHz"]=s.cpuMHz;
    doc["statsMs"]=s.statsMs;
    doc["mirrorA"] = s.mirrorA;
    doc["mirrorB"] = s.mirrorB;
    doc["micSel"] = s.micSel;
    doc["pin"]        = s.pixelPin;
    doc["count"]      = s.pixelCount;
    doc["brightness"] = s.brightness;
    doc["hostname"]   = s.hostname;
    doc["ssid"]       = s.wifiSSID;
    doc["pass"]       = s.wifiPass;
    doc["apSSID"]     = s.apSSID;
    doc["micSrc"]     = s.micSource;
    doc["micBCLK"]    = s.micBCLK;
    doc["micWS"]      = s.micWS;
    doc["micData"]    = s.micData;
    doc["micADC"]     = s.micADCPin;
    doc["micGnd"]     = s.micGndPin;
    doc["volumeBrightness"] = s.volumeBrightness;
    doc["ringSpeed"] = s.ringSpeed;
    doc["speedBoost"] = s.speedBoost;
    doc["ringWidth"] = s.ringWidth;
    doc["ringGap"] = s.ringGap;
    doc["ringFade"] = s.ringFade;
    doc["ringRange"] = s.ringRange;
    doc["rippleThreshold"] = s.rippleThreshold;
    doc["micGain"]    = s.micGain;
    doc["micSmooth"]  = s.micSmoothing;
    doc["gateEn"]     = s.audioGateEnabled;
    doc["gateThresh"] = s.gateThreshold;
    doc["autoCycle"]  = s.autoCycle;
    doc["cycleSec"]   = s.cycleSeconds;
    doc["startup"] = kShowcasePatterns[bootPattern].name;
    doc["wifiEnabled"] = s.wifiEnabled;
    doc["portalEnabled"] = s.portalEnabled;
    doc["captive"] = s.captive;
    doc["localControl"] = s.localControl;
    doc["powerCap"] = s.powerCap;
    for (int idx : playlist) {
        doc["playlist"].add(kShowcasePatterns[idx].name);
        doc["durations"].add(durationSec[idx]);
    }
    String out;
    serializeJson(doc, out);
    if (g_fsMu) xSemaphoreTake(g_fsMu, portMAX_DELAY);
    if (!writeFileAtomic("/settings.json", out)) {
        Serial.println("Failed atomic write to /settings.json");
    }
    if (g_fsMu) xSemaphoreGive(g_fsMu);
}

static void saveSettings() {
    if (g_stagedReboot) return;
    Settings snap;
    if (g_stateMu) xSemaphoreTake(g_stateMu, portMAX_DELAY);
    if (g_stagedReboot) {
        if (g_stateMu) xSemaphoreGive(g_stateMu);
        return;
    }
    g_settingsDirty = false;
    snap = settings;
    if (g_stateMu) xSemaphoreGive(g_stateMu);
    saveSettingsStruct(snap);
}

static void flushSettingsIfDirty() {
    if (g_stagedReboot || !g_settingsDirty) return;
    Settings snap;
    if (g_stateMu) xSemaphoreTake(g_stateMu, portMAX_DELAY);
    if (g_stagedReboot || !g_settingsDirty) {
        if (g_stateMu) xSemaphoreGive(g_stateMu);
        return;
    }
    g_settingsDirty = false;
    snap = settings;
    if (g_stateMu) xSemaphoreGive(g_stateMu);
    saveSettingsStruct(snap);
}

static void stageRebootWithSettings(const Settings& nextSettings) {
    if (g_stateMu) xSemaphoreTake(g_stateMu, portMAX_DELAY);
    g_stagedSettings = nextSettings;
    g_stagedReboot = true;
    g_settingsDirty = false;
    scheduleReboot(200);
    if (g_stateMu) xSemaphoreGive(g_stateMu);
    saveSettingsStruct(nextSettings);
}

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
        Serial.printf("Failed atomic write to %s\n", path.c_str());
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
    writeFileAtomic("/active.wfl", code);
    writeFileAtomic("/active_name.txt", name);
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

