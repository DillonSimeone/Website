#pragma once
#include "PortalControls.h"
#include "PortalHtml.h"
#include "LogHtml.h"
#include "UpdateHtml.h"

inline void handleRoot() {
    sendProgmemChunked("text/html; charset=utf-8", PORTAL_HTML);
}

inline void handleLogPage() {
    sendProgmemChunked("text/html; charset=utf-8", LOG_HTML);
}

inline void handleUpdatePage() {
    sendProgmemChunked("text/html; charset=utf-8", UPDATE_HTML);
}

inline void handleNotFound() {
    server.sendHeader("Location", "http://192.168.4.1", true);
    server.send(302, "text/plain", "");
}

// ============================================================
//  Network & OTA Setup (SoftAP Dedicated on Channel 1, Zero Power-Save)
// ============================================================
inline void setupNetworking() {
    WiFi.persistent(false);
    WiFi.mode(WIFI_AP);

    IPAddress apIP(192, 168, 4, 1);
    IPAddress netMsk(255, 255, 255, 0);
    WiFi.softAPConfig(apIP, apIP, netMsk);
    WiFi.softAP(apSsid.c_str(), apPass.c_str(), 1);
    esp_wifi_set_ps(WIFI_PS_NONE);

    uint8_t primary = 0;
    wifi_second_chan_t second = WIFI_SECOND_CHAN_NONE;
    if (esp_wifi_get_channel(&primary, &second) != ESP_OK || primary != 1 || second != WIFI_SECOND_CHAN_NONE) {
        esp_wifi_set_channel(1, WIFI_SECOND_CHAN_NONE);
    }
    wifi_ps_type_t ps = WIFI_PS_MIN_MODEM;
    if (esp_wifi_get_ps(&ps) != ESP_OK || ps != WIFI_PS_NONE) {
        esp_wifi_set_ps(WIFI_PS_NONE);
    }
    dnsServer.start(DNS_PORT, "*", apIP);

    server.on("/", handleRoot);
    server.on("/log.html", handleLogPage);
    server.on("/log", handleLogPage);
    server.on("/data", handleData);
    server.on("/pair", handlePair);
    server.on("/setFollowerArea", handleSetFollowerArea);
    server.on("/history", handleHistory);
    server.on("/triggers", handleTriggers);
    server.on("/triggers/clear", handleClearTriggers);
    server.on("/espnow", handleEspNowLog);
    server.on("/espnow/clear", handleClearEspNowLog);
    server.on("/diagnostics", handleDiagnostics);
    server.on("/diagnostics.csv", handleDiagnosticsCsv);
    server.on("/diagnostics/clear", handleClearDiagnostics);
    server.on("/set", handleSet);
    server.on("/test", handleTest);
    server.on("/update", HTTP_GET, handleUpdatePage);
    static bool updateComplete = false;
    server.on("/update", HTTP_POST, []() {
        server.sendHeader("Connection", "close");
        server.send(updateComplete ? 200 : 400, "text/plain", updateComplete ? "OK" : "FAIL");
        if (updateComplete) {
            ESP.restart();
        }
    }, []() {
        HTTPUpload& upload = server.upload();
        if (upload.status == UPLOAD_FILE_START) {
            updateComplete = false;
            if (Update.isRunning()) {
                Update.abort();
            }
            Update.begin(UPDATE_SIZE_UNKNOWN);
        } else if (upload.status == UPLOAD_FILE_WRITE && Update.isRunning()) {
            if (upload.currentSize && Update.write(upload.buf, upload.currentSize) == upload.currentSize) {
                esp_task_wdt_reset();
            } else {
                Update.abort();
            }
        } else if (upload.status == UPLOAD_FILE_END && Update.isRunning()) {
            updateComplete = upload.totalSize > 0 && Update.end(true);
        } else if (upload.status == UPLOAD_FILE_ABORTED) {
            Update.abort();
        }
    });

    server.onNotFound(handleNotFound);
    server.begin();

    MDNS.begin(HOSTNAME_MDNS);
    MDNS.addService("http", "tcp", 80);

    ArduinoOTA.setHostname("deafdoorbell-master");
    ArduinoOTA.setPort(3232);
    ArduinoOTA.onProgress([](unsigned int progress, unsigned int total) {
        if (progress > 0 && progress <= total) {
            esp_task_wdt_reset();
        }
    });
    ArduinoOTA.begin();
}

inline void serviceNetworking(unsigned long now) {
    serviceRadioLock(now);
    if (wifiRestartPending && (long)(now - wifiRestartAtMs) >= 0) {
        ESP.restart();
    }
    static unsigned long lastNetHandle = 0;
    // Never interrupt an active 3-chunk (~9.6ms) chime confirmation window with HTTP work
    if (!isAudioMidTrigger() && (now - lastNetHandle >= 20)) {
        dnsServer.processNextRequest();
        server.handleClient();
        ArduinoOTA.handle();
        lastNetHandle = now;
    }
}
