#pragma once
// ─── WebSocket handler ───────────────────────────────────────────────────────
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
        if (g_stateMu) xSemaphoreTake(g_stateMu, portMAX_DELAY);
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
    if (g_stateMu) xSemaphoreTake(g_stateMu, portMAX_DELAY);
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
        if (g_wsMu) xSemaphoreTake(g_wsMu, portMAX_DELAY);
        if (c->status() == WS_CONNECTED && !c->queueIsFull()) c->text(out);
        if (g_wsMu) xSemaphoreGive(g_wsMu);
    } else {
        wsBroadcastText(out);
    }
}

static void wsReplyClient(AsyncWebSocketClient* client, const String& out) {
    if (!client) return;
    if (g_wsMu && xSemaphoreTake(g_wsMu, pdMS_TO_TICKS(50)) != pdTRUE) return;
    if (client->status() == WS_CONNECTED && !client->queueIsFull()) {
        client->text(out);
    }
    if (g_wsMu) xSemaphoreGive(g_wsMu);
}

static void onWsEvent(AsyncWebSocket*, AsyncWebSocketClient* client,
                      AwsEventType type, void* arg, uint8_t* data, size_t len) {
    static constexpr size_t kMaxWsPayload = 4096;
    struct WsFragSlot {
        uint32_t clientId = 0;
        String   buf;
        bool     oversized = false;
    };
    static constexpr size_t kMaxFragClients = 4;
    static WsFragSlot fragSlots[kMaxFragClients];

    auto findOrClaimSlot = [&](uint32_t cid, bool create) -> WsFragSlot* {
        WsFragSlot* emptySlot = nullptr;
        for (size_t i = 0; i < kMaxFragClients; i++) {
            if (fragSlots[i].clientId == cid) return &fragSlots[i];
            if (!emptySlot && fragSlots[i].clientId == 0) emptySlot = &fragSlots[i];
        }
        if (create && emptySlot) {
            emptySlot->clientId = cid;
            emptySlot->buf = "";
            emptySlot->oversized = false;
            return emptySlot;
        }
        return nullptr;
    };

    if (type == WS_EVT_DISCONNECT) {
        if (client) {
            if (WsFragSlot* sl = findOrClaimSlot(client->id(), false)) {
                sl->clientId = 0;
                sl->buf = "";
                sl->oversized = false;
            }
        }
        return;
    }
    if (type == WS_EVT_CONNECT) {
        if (g_stateMu) xSemaphoreTake(g_stateMu, portMAX_DELAY);
        String name = g_currentName;
        String src  = g_currentSource;
        String err  = !g_lastError.isEmpty() ? g_lastError : g_audioError;
        if (g_stateMu) xSemaphoreGive(g_stateMu);

        sendStatus(client);
        // Also send current pattern code so the editor populates immediately
        JsonDocument loaded;
        loaded["type"]  = "loaded";
        loaded["name"]  = name;
        loaded["code"]  = src;
        loaded["error"] = err;
        String out; serializeJson(loaded, out);
        wsReplyClient(client, out);
        return;
    }
    if (type != WS_EVT_DATA || !arg || !client) return;

    AwsFrameInfo* info = (AwsFrameInfo*)arg;
    String msg;
    if (info->final && info->index == 0 && info->len == len) {
        if (info->len > kMaxWsPayload) {
            wsReplyClient(client, "{\"type\":\"compile\",\"success\":false,\"error\":\"payload too large\"}");
            return;
        }
        if (info->opcode != WS_TEXT) return;
        msg = String((const char*)data, len);
    } else {
        WsFragSlot* sl = findOrClaimSlot(client->id(), info->num == 0 && info->index == 0);
        if (!sl) return;
        if (info->num == 0 && info->index == 0) {
            sl->buf = "";
            sl->oversized = (info->len > kMaxWsPayload);
            if (sl->oversized) {
                wsReplyClient(client, "{\"type\":\"compile\",\"success\":false,\"error\":\"payload too large\"}");
                return;
            }
            if (info->opcode != WS_TEXT) {
                sl->clientId = 0;
                return;
            }
            sl->buf.reserve(info->len);
        } else {
            if (sl->oversized) {
                if (info->final && (info->index + len) >= info->len) {
                    sl->clientId = 0;
                    sl->oversized = false;
                }
                return;
            }
            if (info->num > 0 && info->index == 0 && info->opcode != WS_CONTINUATION && info->opcode != WS_TEXT) {
                sl->clientId = 0;
                sl->buf = "";
                return;
            }
        }
        if (sl->buf.length() + len > kMaxWsPayload) {
            sl->oversized = true;
            sl->buf = "";
            wsReplyClient(client, "{\"type\":\"compile\",\"success\":false,\"error\":\"payload too large\"}");
            if (info->final && (info->index + len) >= info->len) {
                sl->clientId = 0;
                sl->oversized = false;
            }
            return;
        }
        sl->buf.concat((const char*)data, len);
        if (!info->final || (info->index + len) < info->len) return;
        msg = std::move(sl->buf);
        sl->buf = "";
        sl->clientId = 0;
    }

    JsonDocument doc;
    if (deserializeJson(doc, msg)) return;
    String action = doc["action"] | "";

    if (action == "live") {
        String code = doc["code"] | "";
        String err;
        bool ok = recompile(code, err);
        String curName;
        if (g_stateMu) xSemaphoreTake(g_stateMu, portMAX_DELAY);
        if (ok) {
            g_currentSource = code;
            if (doc["name"].is<const char*>()) {
                String n = doc["name"].as<const char*>();
                if (!n.isEmpty() && n.length() <= 32) g_currentName = n;
            }
            g_lastError = "";
        } else {
            g_lastError = err;
        }
        curName = g_currentName;
        int matchIdx = findShowcaseIndexByName(curName);
        if (matchIdx >= 0) {
            g_showcaseIdx = matchIdx;
        }
        g_lastCycleMs = millis();
        if (g_stateMu) xSemaphoreGive(g_stateMu);
        if (ok) markActiveDirty();
        Serial.printf("[net] live name=\"%s\" ok=%d\n", curName.c_str(), ok ? 1 : 0);

        JsonDocument resp;
        resp["type"]    = "compile";
        resp["success"] = ok;
        resp["name"]    = curName;
        resp["error"]   = err;
        String out; serializeJson(resp, out);
        wsReplyClient(client, out);
    }
    else if (action == "save") {
        String name = doc["name"] | "Untitled";
        String code = doc["code"] | "";
        if (!isValidPatternName(name)) {
            wsReplyClient(client, "{\"type\":\"compile\",\"success\":false,\"error\":\"name must be 1..17 chars without / or ..\"}");
            return;
        }
        String err;
        bool ok = recompile(code, err);
        String curName;
        if (ok) {
            savePattern(name, code);
            saveActivePattern(name, code);
        }
        if (g_stateMu) xSemaphoreTake(g_stateMu, portMAX_DELAY);
        g_lastError = err;
        curName = g_currentName;
        int matchIdx = findShowcaseIndexByName(curName);
        if (matchIdx >= 0) {
            g_showcaseIdx = matchIdx;
        }
        g_lastCycleMs = millis();
        if (g_stateMu) xSemaphoreGive(g_stateMu);
        g_broadcastPatterns = true;

        JsonDocument resp;
        resp["type"]    = "compile";
        resp["success"] = ok;
        resp["name"]    = curName;
        resp["error"]   = err;
        String out; serializeJson(resp, out);
        wsReplyClient(client, out);
    }
    else if (action == "load") {
        String name = doc["name"] | "";
        loadPattern(name);
        if (g_stateMu) xSemaphoreTake(g_stateMu, portMAX_DELAY);
        String curName = g_currentName;
        String curSrc  = g_currentSource;
        String err     = g_lastError;
        int matchIdx   = findShowcaseIndexByName(curName);
        if (matchIdx >= 0) {
            g_showcaseIdx = matchIdx;
        }
        g_lastCycleMs = millis();
        if (g_stateMu) xSemaphoreGive(g_stateMu);
        if (err.isEmpty()) {
            saveActivePattern(curName, curSrc);
        }
        JsonDocument resp;
        resp["type"]  = "loaded";
        resp["name"]  = curName;
        resp["code"]  = curSrc;
        resp["error"] = err;
        String out; serializeJson(resp, out);
        wsReplyClient(client, out);
    }
    else if (action == "delete") {
        String name = doc["name"] | "";
        if (isValidPatternName(name)) {
            String path = "/patterns/" + name + ".wfl";
            if (g_fsMu) xSemaphoreTake(g_fsMu, portMAX_DELAY);
            if (LittleFS.exists(path)) LittleFS.remove(path);
            if (g_fsMu) xSemaphoreGive(g_fsMu);
        }
        g_broadcastPatterns = true;
    }
    else if (action == "brightness") {
        settings.brightness = constrain(doc["value"] | 128, 0, 255);
        markSettingsDirty();
        g_broadcastStatus = true;
    }
    else if (action == "gateSet") {
        if (doc["enabled"].is<bool>()) settings.audioGateEnabled = doc["enabled"].as<bool>();
        if (doc["thresh"].is<int>())   settings.gateThreshold = constrain(doc["thresh"].as<int>(), 200, 30000);
        if (doc["autoCycle"].is<bool>()) {
            bool prevAuto = settings.autoCycle;
            settings.autoCycle = doc["autoCycle"].as<bool>();
            if (settings.autoCycle && !prevAuto) g_lastCycleMs = millis();
        }
        if (doc["cycleSec"].is<int>()) {
            settings.cycleSeconds = constrain(doc["cycleSec"].as<int>(), 5, 600);
        }
        markSettingsDirty();
        g_broadcastStatus = true;
    }
    else if (action == "count") {
        int n = constrain(doc["value"] | 30, 1, MAX_PIXELS);
        bool changed = false;
        if (g_stateMu) xSemaphoreTake(g_stateMu, portMAX_DELAY);
        int prevN = settings.pixelCount;
        if (n != prevN) {
            settings.pixelCount = n;
            if (g_stagedReboot) g_stagedSettings.pixelCount = n;
            if (n < prevN && prevN > g_clearTailTo) {
                g_clearTailTo = prevN;
            }
            changed = true;
        }
        if (g_stateMu) xSemaphoreGive(g_stateMu);
        if (changed) {
            markSettingsDirty();
            g_broadcastStatus = true;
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
    else if (action == "ringSpeed") {
        settings.ringSpeed = constrain((doc["value"] | 47),15,150);
        markSettingsDirty();
        g_broadcastStatus = true;
    }
    else if (action == "speedBoost") {
        settings.speedBoost = constrain((doc["value"] | 180),0,300);
        markSettingsDirty();
        g_broadcastStatus = true;
    }
    else if (action == "ringWidth") {
        settings.ringWidth = constrain((doc["value"] | 100),40,200);
        markSettingsDirty();
        g_broadcastStatus = true;
    }
    else if (action == "ringGap") {
        settings.ringGap = constrain((doc["value"] | 720),180,1800);
        markSettingsDirty();
        g_broadcastStatus = true;
    }
    else if (action == "ringFade") {
        settings.ringFade = constrain((doc["value"] | 35),0,100);
        markSettingsDirty();
        g_broadcastStatus = true;
    }
    else if (action == "ringRange") {
        settings.ringRange = constrain((doc["value"] | 6000),500,12000);
        markSettingsDirty();
        g_broadcastStatus = true;
    }
    else if (action == "rippleThreshold") {
        settings.rippleThreshold = constrain((doc["value"] | 1250),100,15000);
        markSettingsDirty();
        g_broadcastStatus = true;
    }
    else if (action == "volumeBrightness") {
        settings.volumeBrightness = doc["value"].as<bool>();
        markSettingsDirty();
        g_broadcastStatus = true;
    }
    else if (action=="tune") {
        int idx=findShowcaseIndexByName(doc["name"] | "");
        if (idx>=0) {
            if(g_stateMu) xSemaphoreTake(g_stateMu,portMAX_DELAY);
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
}

// ─── OTA Update Page HTML ────────────────────────────────────────────────────
#ifdef EMBER_AUDIO
#define EMBER_OTA_TITLE "Ember-Audio OTA Update"
#else
#define EMBER_OTA_TITLE "Ember OTA Update"
#endif

static const char UPDATE_HTML[] PROGMEM = R"rawliteral(<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8">
  <title>)rawliteral" EMBER_OTA_TITLE R"rawliteral(</title>
  <meta name="viewport" content="width=device-width, initial-scale=1">)rawliteral" R"rawliteral(
  <style>
    body { background: #0b0d12; color: #e6e9f2; font-family: -apple-system, "Segoe UI", system-ui, sans-serif; padding: 24px; display: flex; justify-content: center; }
    .box { width: 100%; max-width: 420px; background: #141821; border: 1px solid #232938; border-radius: 12px; padding: 24px; }
    h2 { margin: 0 0 12px; background: linear-gradient(135deg, #7c9cff, #ff6d9c); -webkit-background-clip: text; background-clip: text; color: transparent; }
    input[type=file] { margin: 16px 0; width: 100%; color: #8893a8; }
    button { background: linear-gradient(135deg, #7c9cff, #ff6d9c); color: #fff; font-weight: 600; border: none; padding: 12px; width: 100%; border-radius: 8px; cursor: pointer; font-size: 14px; }
    #prg { width: 100%; height: 14px; background: #1a1f2b; border-radius: 7px; overflow: hidden; margin-top: 16px; display: none; border: 1px solid #232938; }
    #bar { width: 0%; height: 100%; background: linear-gradient(90deg, #7c9cff, #46d39a); transition: width 0.1s; }
    a { color: #7c9cff; text-decoration: none; font-size: 13px; display: inline-block; margin-bottom: 12px; }
  </style>
</head>
<body>
  <div class="box">
    <a href="/">&larr; Back to Ember Studio</a>
    <h2>OTA Firmware Update</h2>
    <p style="font-size:0.9em; color:#8893a8;">Select a compiled <code>firmware.bin</code> file to flash over Wi-Fi.</p>
    <form method='POST' action='/update' enctype='multipart/form-data' id='uploadForm'>
      <input type='file' name='update' id='fileInput' accept='.bin' required>
      <button type='submit' id='subBtn'>Flash Firmware</button>
    </form>
    <div id="prg"><div id="bar"></div></div>
    <p id="msg" style="margin-top:12px; font-size:0.85em; text-align:center; color:#8893a8;"></p>
  </div>
  <script>
    const form = document.getElementById('uploadForm');
    form.onsubmit = e => {
      e.preventDefault();
      const file = document.getElementById('fileInput').files[0];
      if (!file) return;
      const xhr = new XMLHttpRequest();
      xhr.open('POST', '/update', true);
      document.getElementById('prg').style.display = 'block';
      document.getElementById('subBtn').disabled = true;
      document.getElementById('msg').innerText = 'Uploading and flashing...';
      xhr.upload.onprogress = ev => {
        if (ev.lengthComputable) {
          const pct = Math.round((ev.loaded / ev.total) * 100);
          document.getElementById('bar').style.width = pct + '%';
        }
      };
      xhr.onload = () => {
        if (xhr.status == 200) {
          document.getElementById('msg').innerText = 'Update successful! Rebooting ESP32...';
          setTimeout(() => location.href = '/', 6000);
        } else {
          document.getElementById('msg').innerText = 'Update Failed: ' + xhr.responseText;
          document.getElementById('subBtn').disabled = false;
        }
      };
      const fd = new FormData();
      fd.append('update', file);
      xhr.send(fd);
    };
  </script>
</body>
</html>)rawliteral";

// ─── Wi-Fi & OTA ─────────────────────────────────────────────────────────────
static bool mdnsHostnameTaken(const char* name) {
    IPAddress addr = MDNS.queryHost(name, 2000);
    if (!addr) return false;
    if (WiFi.status() == WL_CONNECTED) return addr != WiFi.localIP();
    return addr != WiFi.softAPIP();
}

static void setupMDNS() {
    delay(300);

    if (!g_apMode && strcmp(settings.hostname, "ember") == 0 && mdnsHostnameTaken("ember")) {
        uint8_t mac4 = 0, mac5 = 0;
        getDeviceMacSuffix(mac4, mac5);
        snprintf(settings.hostname, sizeof(settings.hostname), "ember-%02x%02x", mac4, mac5);
        Serial.printf("mDNS: ember.local taken, using %s.local\n", settings.hostname);
        saveSettings();
    }

    if (!g_apMode && WiFi.status() == WL_CONNECTED) {
        WiFi.setHostname(settings.hostname);
    }

    if (MDNS.begin(settings.hostname)) {
        MDNS.addService("http", "tcp", 80);
        Serial.printf("mDNS: %s.local\n", settings.hostname);
    } else {
        Serial.printf("mDNS: failed to start for %s\n", settings.hostname);
    }

    ArduinoOTA.setHostname(settings.hostname);
    ArduinoOTA.setPort(3232);
    ArduinoOTA.onStart([]() {
        g_otaUploadSeen = true;
        g_otaUploadFinished = false;
        beginOtaDrain();
    });
    ArduinoOTA.onProgress([](unsigned int, unsigned int) {
        g_otaLastActivityMs = millis();
    });
    ArduinoOTA.onEnd([]() {
        g_otaUploadFinished = true;
        g_otaUploadSeen = false;
        g_otaInProgress = false;
    });
    ArduinoOTA.onError([](ota_error_t) {
        g_otaUploadFinished = false;
        g_otaUploadSeen = false;
        g_otaInProgress = false;
    });
    ArduinoOTA.begin();
}

// Channel 0 is rejected by esp_wifi_set_config on this core, so use the
// driver's own soft-AP default (6) instead of the old forced channel 1.
static bool startSoftApOnce(const char* ssid) {
    const IPAddress ip(192, 168, 4, 1);
    WiFi.persistent(false);
    WiFi.mode(WIFI_OFF);
    delay(100);
    WiFi.mode(WIFI_AP);
    delay(100);
    WiFi.setSleep(false);
    esp_wifi_set_ps(WIFI_PS_NONE);
    WiFi.setTxPower(WIFI_POWER_19_5dBm);
    WiFi.softAPConfig(ip, ip, IPAddress(255, 255, 255, 0));
    return WiFi.softAP(ssid, "ember123", 6, 0, 4);
}

// Captive-portal async DNS responder accepting EDNS0 (ARCount >= 0) queries immediately inside lwIP RX context.
static void handleCaptiveDnsPacket(AsyncUDPPacket& packet) {
    const uint8_t* pkt = packet.data();
    size_t r = packet.length();
    if (!pkt || r < 12 || r > 512) return;

    uint16_t flags   = ((uint16_t)pkt[2] << 8) | pkt[3];
    uint16_t qdCount = ((uint16_t)pkt[4] << 8) | pkt[5];
    // Only handle standard queries (QR=0, OPCODE=0) with at least one question; allow ARCount >= 0 (EDNS0 OPT).
    if ((flags & 0xF800) != 0 || qdCount == 0) return;

    size_t pos = 12;
    bool terminated = false;
    while (pos < r) {
        uint8_t labLen = pkt[pos++];
        if (labLen == 0) {
            terminated = true;
            break;
        }
        if ((labLen & 0xC0) != 0 || pos + labLen > r) return;
        pos += labLen;
    }
    if (!terminated || pos + 4 > r) return;

    size_t qEnd = pos + 4;
    if (qEnd > 512 - 16) return;

    uint16_t qType  = ((uint16_t)pkt[pos] << 8) | pkt[pos + 1];
    uint16_t qClass = ((uint16_t)pkt[pos + 2] << 8) | pkt[pos + 3];

    uint8_t resp[512];
    memcpy(resp, pkt, qEnd);
    uint16_t rFlags = 0x8400 | (flags & 0x0100); // QR=1, AA=1, copy RD, RCODE=0
    resp[2]  = (uint8_t)(rFlags >> 8);
    resp[3]  = (uint8_t)(rFlags & 0xFF);
    resp[4]  = 0; resp[5]  = 1; // QDCOUNT = 1
    resp[8]  = 0; resp[9]  = 0; // NSCOUNT = 0
    resp[10] = 0; resp[11] = 0; // ARCOUNT = 0

    size_t respLen = qEnd;
    if ((qClass == 1 || qClass == 255) && (qType == 1 || qType == 255)) {
        resp[6] = 0; resp[7] = 1; // ANCOUNT = 1
        uint8_t ans[16] = {
            0xC0, 0x0C,             // Name pointer to Question (offset 12)
            0x00, 0x01,             // TYPE = A
            0x00, 0x01,             // CLASS = IN
            0x00, 0x00, 0x00, 0x3C, // TTL = 60s
            0x00, 0x04,             // RDLENGTH = 4
            g_apIp[0], g_apIp[1], g_apIp[2], g_apIp[3]
        };
        memcpy(resp + qEnd, ans, sizeof(ans));
        respLen = qEnd + sizeof(ans);
    } else {
        // Answer AAAA/HTTPS/SVCB with clean NOERROR NODATA so clients immediately fall back to IPv4 A.
        resp[6] = 0; resp[7] = 0;
    }

    packet.write(resp, respLen);
}

static bool bringUpAp(const char* ssid) {
    bool apOk = startSoftApOnce(ssid);
    if (!apOk) {
        Serial.println("AP start failed, retrying");
        apOk = startSoftApOnce(ssid);
    }
    g_apIp = WiFi.softAPIP();
    g_dnsUdp.close();
    g_dnsStarted = settings.captive && g_dnsUdp.listen(53);
    if (g_dnsStarted) {
        g_dnsUdp.onPacket(handleCaptiveDnsPacket);
    }
    Serial.printf("AP up ssid=%s IP=%s ok=%d dns=%d ch=%d\n",
                  ssid,
                  g_apIp.toString().c_str(),
                  (int)apOk,
                  (int)g_dnsStarted,
                  WiFi.channel());
    return apOk;
}

static shared_wifi::StaMonitor g_staMonitor;

static void serviceWiFiReconnect(unsigned long now) {
#ifdef EMBER_AUDIO
    (void)now;
    return;
#else
    g_staMonitor.service(now, settings.wifiSSID, settings.hostname, settings.wifiEnabled, g_apMode);
#endif
}

static void setupWiFi() {
    g_apMode = false;
    uint8_t mac4 = 0, mac5 = 0;
    getDeviceMacSuffix(mac4, mac5);

#ifdef EMBER_AUDIO
    bool credsDirty = false;
    if (settings.apSSID[0] == '\0') {
        snprintf(settings.apSSID, sizeof(settings.apSSID), "Ember-Audio-%02X%02X", mac4, mac5);
        credsDirty = true;
    }
    if (settings.hostname[0] == '\0') {
        snprintf(settings.hostname, sizeof(settings.hostname), "ember-audio-%02x%02x", mac4, mac5);
        credsDirty = true;
    }
    if (settings.wifiSSID[0] != '\0' || settings.wifiPass[0] != '\0') {
        settings.wifiSSID[0] = '\0';
        settings.wifiPass[0] = '\0';
        credsDirty = true;
    }
    if (credsDirty) saveSettings();
    g_apMode = true;
    bringUpAp(settings.apSSID);
    return;
#else
    if (strlen(settings.apSSID) == 0) {
        snprintf(settings.apSSID, sizeof(settings.apSSID), "Ember-%02X%02X", mac4, mac5);
        saveSettings();
    }

    shared_wifi::StaConfig staCfg;
    staCfg.ssid = settings.wifiSSID;
    staCfg.pass = settings.wifiPass;
    staCfg.hostname = settings.hostname;
    if (g_staMonitor.connect(staCfg)) {
        return;
    }
    g_apMode = true;
    bringUpAp(settings.apSSID);
#endif
}

static void sendPortalRedirect(AsyncWebServerRequest* request) {
    String url = "http://" + g_apIp.toString() + "/";
    String body = "<!doctype html><html><head><meta http-equiv=\"refresh\" content=\"0;url=" + url +
                  "\"></head><body>Redirecting to <a href=\"" + url + "\">Ember Studio</a>...</body></html>";
    AsyncWebServerResponse* response = request->beginResponse(302, "text/html", body);
    response->addHeader("Location", url);
    response->addHeader("Cache-Control", "no-cache, no-store, must-revalidate");
    response->addHeader("Pragma", "no-cache");
    response->addHeader("Expires", "-1");
    response->addHeader("Connection", "close");
    request->send(response);
}

class CaptiveRequestHandler : public AsyncWebHandler {
public:
    CaptiveRequestHandler() {}
    virtual ~CaptiveRequestHandler() {}

#ifdef EMBER_C6
    bool canHandle(AsyncWebServerRequest *request) const override {
#else
    bool canHandle(AsyncWebServerRequest *request) override {
#endif
        char host[96];
        strlcpy(host, request->host().c_str(), sizeof(host));
        char* colon = strchr(host, ':');
        if (colon) *colon = '\0';
        for (char* p = host; *p; ++p) *p = (char)tolower((unsigned char)*p);
        char localName[80];
        snprintf(localName, sizeof(localName), "%s.local", settings.hostname);
        for (char* p = localName; *p; ++p) *p = (char)tolower((unsigned char)*p);
        char apStr[20];
        strlcpy(apStr, g_apIp.toString().c_str(), sizeof(apStr));
        return strcmp(host, apStr) != 0 &&
               strcmp(host, "192.168.4.1") != 0 &&
               strcmp(host, "ember-audio.local") != 0 &&
               strcmp(host, "ember.local") != 0 &&
               strcmp(host, localName) != 0;
    }

    void handleRequest(AsyncWebServerRequest *request) override {
        sendPortalRedirect(request);
    }
};

// ─── Setup ───────────────────────────────────────────────────────────────────
static void startPortal() {
    ws.onEvent(onWsEvent);
    server.addHandler(&ws);
    if (settings.captive && g_apMode) {
        server.addHandler(new CaptiveRequestHandler());
        const char* probes[] = {
            "/generate_204", "/gen_204", "/mobile/status.php",
            "/hotspot-detect.html", "/library/test/success.html",
            "/ncsi.txt", "/connecttest.txt", "/redirect", "/fwlink",
            "/success.txt", "/canonical.html", "/kindle-wifi/wifiredirect.html",
            "/check_network_status.txt", "/connectivity-check.html", "/connectivity-check.txt"
        };
        for (const char* path : probes) {
            server.on(path, HTTP_ANY, [](AsyncWebServerRequest* r) { sendPortalRedirect(r); });
        }
    }

    server.on("/", HTTP_GET, [](AsyncWebServerRequest* r) {
        r->send(LittleFS, "/index.html", "text/html");
    });
    server.on("/manual.html", HTTP_GET, [](AsyncWebServerRequest* r) {
        if (LittleFS.exists("/manual.html") || LittleFS.exists("/manual.html.gz"))
            r->send(LittleFS, "/manual.html", "text/html");
        else
            r->redirect("/");
    });
    server.on("/favicon.ico", HTTP_GET, [](AsyncWebServerRequest* r) {
        r->send(204);
    });
    server.on("/demo.json", HTTP_GET, [](AsyncWebServerRequest* r) {
        if (LittleFS.exists("/demo.json") || LittleFS.exists("/demo.json.gz"))
            r->send(LittleFS, "/demo.json", "application/json");
        else
            r->send(200, "application/json", "[]");
    });
    server.on("/api/patterns", HTTP_GET, [](AsyncWebServerRequest* r) {
        AsyncWebServerResponse* resp = r->beginResponse(200, "application/json", patternListJson());
        resp->addHeader("Access-Control-Allow-Origin", "*");
        r->send(resp);
    });
    server.on("/api/patterns", HTTP_OPTIONS, [](AsyncWebServerRequest* r) {
        AsyncWebServerResponse* resp = r->beginResponse(204);
        resp->addHeader("Access-Control-Allow-Origin", "*");
        r->send(resp);
    });
    server.on("/api/discover", HTTP_GET, [](AsyncWebServerRequest* r) {
        JsonDocument doc;
        doc["device"]       = "ember";
        doc["hostname"]     = settings.hostname;
        doc["ip"]           = g_apMode ? WiFi.softAPIP().toString() : WiFi.localIP().toString();
        doc["apMode"]       = g_apMode;
        doc["localControl"] = settings.localControl;
        doc["powerCap"]     = settings.powerCap;
        doc["bright"]          = settings.brightness;
        doc["brownoutLockout"] = g_brownoutLockout;
        doc["maxBright"]       = g_brownoutLockout ? 0 : 255;
        doc["maxBrightPct"]    = g_brownoutLockout ? 0 : 100;
        doc["brownouts"]       = g_brownoutCount;
        doc["resetReason"]     = resetReasonLabel(g_lastResetReason);
        doc["count"]           = settings.pixelCount;
        if (g_stateMu) xSemaphoreTake(g_stateMu, portMAX_DELAY);
        doc["name"]         = g_currentName;
        if (g_stateMu) xSemaphoreGive(g_stateMu);
        String out;
        serializeJson(doc, out);
        AsyncWebServerResponse* resp = r->beginResponse(200, "application/json", out);
        resp->addHeader("Access-Control-Allow-Origin", "*");
        resp->addHeader("Cache-Control", "no-store");
        r->send(resp);
    });
    server.on("/api/discover", HTTP_OPTIONS, [](AsyncWebServerRequest* r) {
        AsyncWebServerResponse* resp = r->beginResponse(204);
        resp->addHeader("Access-Control-Allow-Origin", "*");
        r->send(resp);
    });
    // DeafDoorbell-style HTTP polling & control fallbacks so CaptivePortalLogin WebViews stay live even without WS.
    server.on("/api/sensors", HTTP_GET, [](AsyncWebServerRequest* r) {
        JsonDocument doc;
        buildSensorsJson(doc, true, true);
        String out;
        serializeJson(doc, out);
        AsyncWebServerResponse* resp = r->beginResponse(200, "application/json", out);
        resp->addHeader("Access-Control-Allow-Origin", "*");
        resp->addHeader("Cache-Control", "no-cache, no-store, must-revalidate");
        r->send(resp);
    });
    server.on("/api/active", HTTP_GET, [](AsyncWebServerRequest* r) {
        JsonDocument doc;
        if (g_stateMu) xSemaphoreTake(g_stateMu, portMAX_DELAY);
        doc["name"]  = g_currentName;
        doc["code"]  = g_currentSource;
        doc["error"] = g_lastError;
        if (g_stateMu) xSemaphoreGive(g_stateMu);
        doc["bright"] = settings.brightness;
        doc["count"]  = settings.pixelCount;
        String out;
        serializeJson(doc, out);
        AsyncWebServerResponse* resp = r->beginResponse(200, "application/json", out);
        resp->addHeader("Access-Control-Allow-Origin", "*");
        resp->addHeader("Cache-Control", "no-cache, no-store, must-revalidate");
        r->send(resp);
    });
    server.on("/api/gate", HTTP_ANY, [](AsyncWebServerRequest* r) {
        if (r->hasParam("enabled")) {
            String v = r->getParam("enabled")->value();
            settings.audioGateEnabled = (v == "1" || v == "true");
        }
        if (r->hasParam("thresh")) {
            settings.gateThreshold = constrain(r->getParam("thresh")->value().toInt(), 200, 30000);
        }
        if (r->hasParam("autoCycle")) {
            String v = r->getParam("autoCycle")->value();
            bool prevAuto = settings.autoCycle;
            settings.autoCycle = (v == "1" || v == "true");
            if (settings.autoCycle && !prevAuto) g_lastCycleMs = millis();
        }
        if (r->hasParam("cycleSec")) {
            settings.cycleSeconds = constrain(r->getParam("cycleSec")->value().toInt(), 5, 600);
        }
        markSettingsDirty();
        g_broadcastStatus = true;
        JsonDocument doc;
        doc["ok"]        = true;
        doc["autoCycle"] = settings.autoCycle;
        doc["cycleSec"]  = settings.cycleSeconds;
        doc["gateEn"]    = settings.audioGateEnabled;
        doc["gateThresh"]= settings.gateThreshold;
        String out;
        serializeJson(doc, out);
        AsyncWebServerResponse* resp = r->beginResponse(200, "application/json", out);
        resp->addHeader("Access-Control-Allow-Origin", "*");
        resp->addHeader("Cache-Control", "no-store");
        r->send(resp);
    });
    server.on("/api/live", HTTP_POST, [](AsyncWebServerRequest* r) {
        String code = r->hasParam("code", true) ? r->getParam("code", true)->value() : "";
        String name = r->hasParam("name", true) ? r->getParam("name", true)->value() : "";
        if (code.length() > 4096) {
            AsyncWebServerResponse* resp = r->beginResponse(413, "application/json", "{\"ok\":false,\"error\":\"payload too large\"}");
            resp->addHeader("Access-Control-Allow-Origin", "*");
            r->send(resp);
            return;
        }
        String err;
        bool ok = recompile(code, err);
        String curName;
        if (g_stateMu) xSemaphoreTake(g_stateMu, portMAX_DELAY);
        if (ok) {
            g_currentSource = code;
            if (!name.isEmpty() && name.length() <= 32) g_currentName = name;
            g_lastError = "";
        } else {
            g_lastError = err;
        }
        curName = g_currentName;
        int matchIdx = findShowcaseIndexByName(curName);
        if (matchIdx >= 0) g_showcaseIdx = matchIdx;
        g_lastCycleMs = millis();
        if (g_stateMu) xSemaphoreGive(g_stateMu);
        if (ok) markActiveDirty();
        Serial.printf("[net] live name=\"%s\" ok=%d\n", curName.c_str(), ok ? 1 : 0);
        JsonDocument doc;
        doc["ok"]    = ok;
        doc["name"]  = curName;
        doc["error"] = err;
        String out;
        serializeJson(doc, out);
        AsyncWebServerResponse* resp = r->beginResponse(ok ? 200 : 400, "application/json", out);
        resp->addHeader("Access-Control-Allow-Origin", "*");
        resp->addHeader("Cache-Control", "no-store");
        r->send(resp);
    });
    server.on("/api/set", HTTP_ANY, [](AsyncWebServerRequest* r) {
        if (r->hasParam("bright")) {
            int prevB = settings.brightness;
            settings.brightness = constrain(r->getParam("bright")->value().toInt(), 0, 255);
            markSettingsDirty();
            g_broadcastStatus = true;
            Serial.printf("[net] /api/set bright=%d (was %d)\n", settings.brightness, prevB);
        }
        if (r->hasParam("count")) {
            int n = constrain(r->getParam("count")->value().toInt(), 1, MAX_PIXELS);
            if (g_stateMu && xSemaphoreTake(g_stateMu, pdMS_TO_TICKS(50)) != pdTRUE) {
                AsyncWebServerResponse* busy = r->beginResponse(503, "application/json", "{\"ok\":false,\"error\":\"busy\"}");
                busy->addHeader("Access-Control-Allow-Origin", "*");
                r->send(busy);
                return;
            }
            bool changed = false;
            int prevN = settings.pixelCount;
            if (n != prevN) {
                settings.pixelCount = n;
                if (g_stagedReboot) g_stagedSettings.pixelCount = n;
                if (n < prevN && prevN > g_clearTailTo) g_clearTailTo = prevN;
                changed = true;
            }
            if (g_stateMu) xSemaphoreGive(g_stateMu);
            if (changed) {
                markSettingsDirty();
                g_broadcastStatus = true;
                Serial.printf("[net] /api/set count=%d (was %d, max=%d)\n", n, prevN, MAX_PIXELS);
            }
        }
        if (r->hasParam("powerCap")) {
            String v = r->getParam("powerCap")->value();
            bool prevCap = settings.powerCap;
            settings.powerCap = (v == "1" || v == "true");
            markSettingsDirty();
            g_broadcastStatus = true;
            Serial.printf("[net] /api/set powerCap=%d (was %d)\n", settings.powerCap ? 1 : 0, prevCap ? 1 : 0);
        }
        if (r->hasParam("resetPower")) {
            String v = r->getParam("resetPower")->value();
            if (v == "1" || v == "true") {
                resetBrownoutGuard();
                g_broadcastStatus = true;
            }
        }
        JsonDocument doc;
        doc["ok"]              = true;
        doc["bright"]          = settings.brightness;
        doc["brownoutLockout"] = g_brownoutLockout;
        doc["maxBright"]       = g_brownoutLockout ? 0 : 255;
        doc["maxBrightPct"]    = g_brownoutLockout ? 0 : 100;
        doc["brownouts"]       = g_brownoutCount;
        doc["count"]           = settings.pixelCount;
        doc["powerCap"]        = settings.powerCap;
        String out;
        serializeJson(doc, out);
        AsyncWebServerResponse* resp = r->beginResponse(200, "application/json", out);
        resp->addHeader("Access-Control-Allow-Origin", "*");
        resp->addHeader("Cache-Control", "no-store");
        r->send(resp);
    });
    server.on("/api/reboot", HTTP_OPTIONS, [](AsyncWebServerRequest* r) {
        AsyncWebServerResponse* resp = r->beginResponse(204);
        resp->addHeader("Access-Control-Allow-Origin", "*");
        r->send(resp);
    });
    server.on("/api/reboot", HTTP_POST, [](AsyncWebServerRequest* r) {
        AsyncWebServerResponse* resp = r->beginResponse(200, "text/plain", "rebooting");
        resp->addHeader("Access-Control-Allow-Origin", "*");
        r->send(resp);
        scheduleReboot(200);
    });
    server.on("/update", HTTP_GET, [](AsyncWebServerRequest* r) {
        r->send_P(200, "text/html", UPDATE_HTML);
    });
    server.on("/update", HTTP_POST,
        [](AsyncWebServerRequest* r) {
            if (g_otaOwner && g_otaOwner != r) {
                AsyncWebServerResponse* busy = r->beginResponse(409, "text/plain", "OTA busy");
                busy->addHeader("Connection", "close");
                r->send(busy);
                return;
            }
            bool ok = g_otaUploadSeen && g_otaUploadFinished && !Update.hasError();
            g_otaUploadSeen = false;
            g_otaUploadFinished = false;
            g_otaOwner = nullptr;
            AsyncWebServerResponse* resp = r->beginResponse(ok ? 200 : 400, "text/plain", ok ? "OK" : "FAIL");
            resp->addHeader("Connection", "close");
            r->send(resp);
            if (ok) {
                scheduleReboot(350);
            } else {
                if (Update.isRunning()) Update.abort();
                g_otaInProgress = false;
            }
        },
        [](AsyncWebServerRequest* r, String filename, size_t index, uint8_t* data, size_t len, bool final) {
            if (!index) {
                if (g_otaInProgress || g_otaOwner) {
                    return;
                }
                g_otaOwner = r;
                g_otaUploadSeen = true;
                g_otaUploadFinished = false;
                beginOtaDrain();
                r->onDisconnect([r]() {
                    if (g_otaOwner == r && g_otaInProgress && !g_otaUploadFinished) {
                        if (Update.isRunning()) Update.abort();
                        g_otaUploadSeen = false;
                        g_otaInProgress = false;
                        g_otaOwner = nullptr;
                    }
                });
                Serial.printf("OTA Update Start: %s\n", filename.c_str());
                if (!Update.begin(UPDATE_SIZE_UNKNOWN)) {
                    Update.printError(Serial);
                    g_otaUploadSeen = false;
                    g_otaInProgress = false;
                    g_otaOwner = nullptr;
                    return;
                }
            }
            if (g_otaOwner != r) return;
            g_otaLastActivityMs = millis();
            if (len > 0 && Update.isRunning() && !Update.hasError()) {
                if (Update.write(data, len) != len) {
                    Update.printError(Serial);
                    Update.abort();
                    g_otaUploadSeen = false;
                    g_otaInProgress = false;
                    g_otaOwner = nullptr;
                }
            }
            if (final) {
                if (Update.isRunning() && Update.end(true)) {
                    g_otaUploadFinished = true;
                    Serial.printf("OTA Update Success: %uB\n", (unsigned)(index + len));
                } else {
                    if (Update.isRunning()) Update.abort();
                    Update.printError(Serial);
                    g_otaUploadSeen = false;
                    g_otaInProgress = false;
                    g_otaOwner = nullptr;
                }
            }
        }
    );
    server.onNotFound([](AsyncWebServerRequest* r) {
        if (settings.captive && g_apMode && !r->url().startsWith("/api/") && r->url() != "/ws") {
            sendPortalRedirect(r);
        } else {
            r->send(404, "text/plain", "not found");
        }
    });
    server.begin();
}

