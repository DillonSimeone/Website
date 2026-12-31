#include "../../../00_SharedCode/StartupHealth/src/FieldTrace.h"
#include <StationStartup.h>
#include "Portal.h"
#include "Storage.h"
#include "Strip.h"
#include <Arduino.h>
#include <WiFi.h>
#include <ESPAsyncWebServer.h>
#include <AsyncWebSocket.h>
#include <ESPmDNS.h>
#include <LittleFS.h>
#include <ArduinoJson.h>
#include <mutex>

namespace {
std::mutex settingsMutex;
AsyncWebServer server(80);
AsyncWebSocket ws("/ws");

// --- WebSocket Handler ---
void onWsEvent(AsyncWebSocket* server, AsyncWebSocketClient* client, AwsEventType type, void* arg, uint8_t* data, size_t len) {
    if (type == WS_EVT_DATA) {
        String msg = "";
        for (size_t i = 0; i < len; i++) msg += (char)data[i];

        JsonDocument doc;
        DeserializationError err = deserializeJson(doc, msg);
        if (err) return;

        String action = doc["action"] | "";

        if (action == "live") {
            String code = doc["code"] | "";
            setPatternCode(code);

            // Send confirmation
            JsonDocument resp;
            resp["type"] = "compile";
            resp["success"] = true;
            String out;
            serializeJson(resp, out);
            client->text(out);
        }
        else if (action == "save") {
            String name = doc["name"] | "Untitled";
            String code = doc["code"] | "";
            savePattern(name, code);

            // Broadcast pattern list update
            String patternList = getPatternList();
            String out = "{\"type\":\"patterns\",\"list\":" + patternList + "}";
            ws.textAll(out);
        }
        else if (action == "load") {
            String name = doc["name"] | "";
            loadPattern(name);

            JsonDocument resp;
            resp["type"] = "loaded";
            resp["name"] = currentPatternName;
            resp["code"] = patternCode();
            String out;
            serializeJson(resp, out);
            client->text(out);
        }
        else if (action == "setColor") {
            // Quick color set from picker
            float h = doc["h"] | 0.0f;
            float s = doc["s"] | 1.0f;
            float v = doc["v"] | 1.0f;
            setPatternCode("hsv(" + String(h, 3) + ", " + String(s, 3) + ", " + String(v, 3) + ")");
        }
        else if (action == "brightness") {
            std::lock_guard<std::mutex> guard(settingsMutex);
            const int value = constrain((doc["value"] | 128), 0, 255);
            if (value != settings.brightness) {
                setBrightness(value);
                markBrightnessDirty();
            }
        }
    }
}

// --- WiFi Setup ---
void setupWiFi() {
    if (strlen(settings.wifiSSID) > 0) {
        C3_TRACE(Serial.print("Connecting to WiFi"));
        if (portalSession::startStation(settings.wifiSSID, settings.wifiPass, 10000, 500)) {
            C3_TRACE(Serial.print("IP: "));
            C3_TRACE(Serial.println(WiFi.localIP()));
            return;
        }
    }

    // Fallback to AP mode
    WiFi.mode(WIFI_AP);
    WiFi.softAP(settings.hostname, "webfastled");
    C3_TRACE(Serial.print("AP Mode: "));
    C3_TRACE(Serial.println(WiFi.softAPIP()));
}
}

void startPortal() {
    setupWiFi();

    if (MDNS.begin(settings.hostname)) {
        C3_TRACE(Serial.println("mDNS: " + String(settings.hostname) + ".local"));
    }

    // WebSocket
    ws.onEvent(onWsEvent);
    server.addHandler(&ws);

    // Static files
    server.on("/", HTTP_GET, [](AsyncWebServerRequest* req) {
        req->send(LittleFS, "/index.html", "text/html");
    });
    server.on("/style.css", HTTP_GET, [](AsyncWebServerRequest* req) {
        req->send(LittleFS, "/style.css", "text/css");
    });
    server.on("/script.js", HTTP_GET, [](AsyncWebServerRequest* req) {
        req->send(LittleFS, "/script.js", "text/javascript");
    });

    // API endpoints
    server.on("/api/settings", HTTP_GET, [](AsyncWebServerRequest* req) {
        JsonDocument doc;
        doc["pin"] = settings.pixelPin;
        doc["count"] = settings.pixelCount;
        doc["brightness"] = settings.brightness;
        doc["hostname"] = settings.hostname;
        doc["ssid"] = settings.wifiSSID;
        String out;
        serializeJson(doc, out);
        req->send(200, "application/json", out);
    });

    server.on("/api/settings", HTTP_POST, [](AsyncWebServerRequest* req) {
        std::lock_guard<std::mutex> guard(settingsMutex);
        if (req->hasParam("pin", true)) settings.pixelPin = req->getParam("pin", true)->value().toInt();
        if (req->hasParam("count", true)) {
            settings.pixelCount = constrain(req->getParam("count", true)->value().toInt(), 1, 1000);
        }
        if (req->hasParam("brightness", true)) {
            settings.brightness = constrain(req->getParam("brightness", true)->value().toInt(), 0, 255);
        }
        if (req->hasParam("hostname", true)) strlcpy(settings.hostname, req->getParam("hostname", true)->value().c_str(), sizeof(settings.hostname));
        if (req->hasParam("ssid", true)) strlcpy(settings.wifiSSID, req->getParam("ssid", true)->value().c_str(), sizeof(settings.wifiSSID));
        if (req->hasParam("pass", true)) strlcpy(settings.wifiPass, req->getParam("pass", true)->value().c_str(), sizeof(settings.wifiPass));
        if (!saveSettings()) {
            req->send(500, "text/plain", "Settings write failed");
            return;
        }
        req->send(200, "text/plain", "OK - Reboot to apply");
    });

    server.on("/api/patterns", HTTP_GET, [](AsyncWebServerRequest* req) {
        req->send(200, "application/json", getPatternList());
    });

    server.on("/api/reboot", HTTP_POST, [](AsyncWebServerRequest* req) {
        std::lock_guard<std::mutex> guard(settingsMutex);
        if (!flushBrightness(true)) {
            req->send(500, "text/plain", "Brightness write failed");
            return;
        }
        req->send(200, "text/plain", "Rebooting...");
        delay(500);
        ESP.restart();
    });

    server.onNotFound([](AsyncWebServerRequest* req) {
        req->send(404, "text/plain", "Not Found");
    });

    server.begin();
    C3_TRACE(Serial.println("Server started"));
}

void servicePortal() {
    ws.cleanupClients();
    std::unique_lock<std::mutex> guard(settingsMutex, std::try_to_lock);
    if (guard.owns_lock()) {
        flushBrightness();
    }
}
