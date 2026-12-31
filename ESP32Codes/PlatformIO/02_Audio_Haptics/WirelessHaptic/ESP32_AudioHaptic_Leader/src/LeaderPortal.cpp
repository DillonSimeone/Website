#include "../../../../00_SharedCode/StartupHealth/src/FieldTrace.h"
#include <Arduino.h>
#include "LeaderPortal.h"

#if ENABLE_WEB_UI
#include <WiFi.h>
#include "SettingsFields.h"
#include <WebServer.h>
#include <DNSServer.h>
#include <LittleFS.h>

static bool webUiActive = true;
static uint32_t lastButtonPress = 0;
static bool lastButtonState = HIGH;

DNSServer dnsServer;
WebServer server(80);
const char* ap_ssid = "DillonSimeoneHaptics";
const char* ap_password = "dillionhaptics";

String buildDataPanelHTML(const LeaderEngine& engine) {
    String html = "<div class='mon'>";
    html += "<div class='mi'><div class='ml'>Audio (MAD)</div><div class='mv'>" + String((int)engine.currentMAD) + "</div></div>";
    html += "<div class='mi'><div class='ml'>Peak Freq (Hz)</div><div class='mv'>" + String((int)engine.currentFreq) + "</div></div>";
    html += "<div class='mi'><div class='ml'>Bass Energy</div><div class='mv'>" + String((int)engine.bassEnergy) + "</div></div>";
    html += "<div class='mi'><div class='ml'>Treble Energy</div><div class='mv'>" + String((int)engine.trebleEnergy) + "</div></div>";
    html += "</div>";
    return html;
}

template<typename T, size_t N>
static void appendSettings(String& json, const Config& config, const Setting<T> (&fields)[N]) {
    for (const auto& field : fields) {
        if (json.length() > 1) {
            json += ',';
        }
        json += '"';
        json += field.key;
        json += "\":";
        json += String(config.*field.member);
    }
}

template<typename T, size_t N>
static bool readSettings(Config& config, const Setting<T> (&fields)[N]) {
    for (const auto& field : fields) {
        if (server.hasArg(field.key) && !field.parse(config, server.arg(field.key).c_str())) {
            return false;
        }
    }
    return true;
}

void setupWebUI(Config& config, const LeaderEngine& engine) {
    if (!LittleFS.begin()) {
        C3_TRACE(Serial.println("LittleFS Mount Failed"));
        return;
    }
    WiFi.softAP(ap_ssid, ap_password, 1);
    IPAddress IP = WiFi.softAPIP();
    dnsServer.start(53, "*", IP);

    server.on("/data", HTTP_GET, [&engine]() {
        server.send(200, "text/html", buildDataPanelHTML(engine));
    });

    server.on("/config", HTTP_GET, [&config]() {
        String json = "{";
        appendSettings(json, config, floatFields);
        appendSettings(json, config, intFields);
        appendSettings(json, config, byteFields);
        appendSettings(json, config, boolFields);
        json += "}";
        server.send(200, "application/json", json);
    });

    server.on("/save", HTTP_POST, [&config]() {
        Config candidate = config;
        if (!readSettings(candidate, floatFields) || !readSettings(candidate, intFields) ||
            !readSettings(candidate, byteFields) || !readSettings(candidate, boolFields)) {
            server.send(400, "text/plain", "Invalid setting or value outside the control range");
            return;
        }
        if (!saveConfig(candidate)) {
            server.send(500, "text/plain", "Settings could not be saved");
            return;
        }
        config = candidate;
        server.send(200, "text/html", "<html><body><h1>Saved! Haptics Updated.</h1><script>setTimeout(function(){location.href='/'},1500)</script></body></html>");
    });

    server.on("/defaults", HTTP_POST, [&config]() {
        const Config candidate{};
        if (!saveConfig(candidate)) {
            server.send(500, "text/plain", "Settings could not be saved");
            return;
        }
        config = candidate;
        server.send(200, "text/html", "<html><body><h1>Reset to Defaults Successful!</h1><script>setTimeout(function(){location.href='/'},1500)</script></body></html>");
    });

    server.on("/generate_204", []() { server.send(204); });
    server.on("/favicon.ico", []() { server.send(404); });
    server.serveStatic("/", LittleFS, "/index.html");

    server.on("/kill", HTTP_GET, []() {
        server.send(200, "text/plain", "Going Dark...");
        webUiActive = false;
        server.stop();
        dnsServer.stop();
        C3_TRACE(Serial.println("Performance Mode Active. Services Stopped."));
    });

    server.onNotFound([]() {
        server.sendHeader("Location", "/", true);
        server.send(302, "text/plain", "");
    });

    server.begin();
}

void servicePortal(bool buttonHigh, uint32_t nowMs) {
    if (buttonHigh == LOW && lastButtonState == HIGH && (nowMs - lastButtonPress > 200)) {
        webUiActive = !webUiActive;
        lastButtonPress = nowMs;
        if (webUiActive) {
            server.begin();
            dnsServer.start(53, "*", WiFi.softAPIP());
            C3_TRACE(Serial.println("Web UI Enabled."));
        } else {
            server.stop();
            dnsServer.stop();
            C3_TRACE(Serial.println("Performance Mode Enabled."));
        }
    }
    lastButtonState = buttonHigh;

    // --- 2. WEB UI HANDLING (GATED TO 10Hz) ---
    if (webUiActive) {
        static uint32_t lastWebCheck = 0;
        if (nowMs - lastWebCheck > 100) {
            dnsServer.processNextRequest();
            server.handleClient();
            lastWebCheck = nowMs;
        }
    }
}
#endif
