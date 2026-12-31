#include <FieldTrace.h>
#pragma once

static bool readPortalFlag(AsyncWebServerRequest* request, const char* key, bool fallback) {
    if (!request->hasParam(key)) {
        return fallback;
    }
    const String value = request->getParam(key)->value();
    return value == "1" || value == "true";
}

static void registerControlRoutes() {
    server.on("/api/gate", HTTP_ANY, [](AsyncWebServerRequest* r) {
        setPortalGate(
            readPortalFlag(r, "enabled", settings.audioGateEnabled),
            r->hasParam("thresh") ? r->getParam("thresh")->value().toInt() : settings.gateThreshold,
            readPortalFlag(r, "autoCycle", settings.autoCycle),
            r->hasParam("cycleSec") ? r->getParam("cycleSec")->value().toInt() : settings.cycleSeconds);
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
        String curName;
        const bool ok = applyLiveCode(code, name, curName, err);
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
            setPortalBrightness(r->getParam("bright")->value().toInt());
            C3_TRACE(Serial.printf("[net] /api/set bright=%d (was %d)\n", settings.brightness, prevB));
        }
        if (r->hasParam("count") && !setPortalCount(r->getParam("count")->value().toInt())) {
            AsyncWebServerResponse* busy = r->beginResponse(503, "application/json", "{\"ok\":false,\"error\":\"busy\"}");
            busy->addHeader("Access-Control-Allow-Origin", "*");
            r->send(busy);
            return;
        }
        if (r->hasParam("powerCap")) {
            String v = r->getParam("powerCap")->value();
            bool prevCap = settings.powerCap;
            settings.powerCap = (v == "1" || v == "true");
            markSettingsDirty();
            g_broadcastStatus = true;
            C3_TRACE(Serial.printf("[net] /api/set powerCap=%d (was %d)\n", settings.powerCap ? 1 : 0, prevCap ? 1 : 0));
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
}
