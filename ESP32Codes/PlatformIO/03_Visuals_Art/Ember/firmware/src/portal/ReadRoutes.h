#pragma once

static void registerReadRoutes() {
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
        if (g_stateMu && xSemaphoreTake(g_stateMu, pdMS_TO_TICKS(50)) != pdTRUE) {
            r->send(503, "text/plain", "busy");
            return;
        }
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
        if (g_stateMu && xSemaphoreTake(g_stateMu, pdMS_TO_TICKS(50)) != pdTRUE) {
            r->send(503, "text/plain", "busy");
            return;
        }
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
}
