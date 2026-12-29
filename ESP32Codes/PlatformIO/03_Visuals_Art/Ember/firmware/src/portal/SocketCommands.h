#pragma once

static void sendCompileResult(AsyncWebSocketClient* client, bool ok, const String& curName, const String& err) {
    JsonDocument resp;
    resp["type"]    = "compile";
    resp["success"] = ok;
    resp["name"]    = curName;
    resp["error"]   = err;
    String out; serializeJson(resp, out);
    wsReplyClient(client, out);
}

static void handleSocketCommand(AsyncWebSocketClient* client, const String& action, JsonDocument& doc) {
    if (action == "live") {
        String code = doc["code"] | "";
        String err;
        String curName;
        const bool ok = applyLiveCode(code, doc["name"] | "", curName, err);
        sendCompileResult(client, ok, curName, err);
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
        if (g_stateMu && xSemaphoreTake(g_stateMu, portMAX_DELAY) != pdTRUE) {
            return;
        }
        g_lastError = err;
        curName = g_currentName;
        refreshShowcaseSelection();
        if (g_stateMu) xSemaphoreGive(g_stateMu);
        g_broadcastPatterns = true;
        sendCompileResult(client, ok, curName, err);
    }
    else if (action == "load") {
        String name = doc["name"] | "";
        loadPattern(name);
        if (g_stateMu && xSemaphoreTake(g_stateMu, portMAX_DELAY) != pdTRUE) {
            return;
        }
        String curName = g_currentName;
        String curSrc  = g_currentSource;
        String err     = g_lastError;
        refreshShowcaseSelection();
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
            if (g_fsMu && xSemaphoreTake(g_fsMu, portMAX_DELAY) != pdTRUE) {
                return;
            }
            if (LittleFS.exists(path)) LittleFS.remove(path);
            if (g_fsMu) xSemaphoreGive(g_fsMu);
        }
        g_broadcastPatterns = true;
    }
    else {
        handleSocketSettings(client, action, doc);
    }
}
