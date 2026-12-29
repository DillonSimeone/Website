#pragma once
#include <WiFi.h>
#include <WebServer.h>
#include <DNSServer.h>
#include <ESPmDNS.h>
#include <ArduinoOTA.h>
#include <Update.h>
#include <esp_wifi.h>
#include <esp_task_wdt.h>
#include "Config.h"
#include "TelemetryLog.h"
#include "EspNowManager.h"
#include "AudioEngine.h"

inline DNSServer dnsServer;
inline WebServer server(80);
static const byte DNS_PORT = 53;
inline bool wifiRestartPending = false;
inline unsigned long wifiRestartAtMs = 0;

inline void serviceAudioDuringHttp() {
    esp_task_wdt_reset();
    sampleAndProcessAudio(millis());
    serviceEspNow(millis());
}

inline void sendProgmemChunked(const char* contentType, const char* progmem) {
    const size_t total = strlen_P(progmem);
    const size_t CHUNK = 1024;
    char buf[CHUNK];
    size_t offset = 0;

    server.setContentLength(CONTENT_LENGTH_UNKNOWN);
    server.send(200, contentType, "");
    while (offset < total) {
        size_t n = min(CHUNK, total - offset);
        memcpy_P(buf, progmem + offset, n);
        server.sendContent(buf, n);
        serviceAudioDuringHttp();
        offset += n;
    }
    server.sendContent("", 0);
}


// ============================================================
//  Web Server Handlers (Batched Zero-Heap Buffer Optimization)
// ============================================================
