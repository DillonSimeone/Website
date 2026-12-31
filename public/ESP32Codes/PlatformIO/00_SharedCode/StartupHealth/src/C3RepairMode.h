#pragma once
#include <Arduino.h>
#ifdef HAXEL_BLU
#include <BLE.h>
#else
#include <WiFi.h>
#endif

namespace startupHealth {
// Only reached before product setup. No filesystem, actuator, credential or OTA access.
static __attribute__((noinline, optimize("Os"))) void recovery(uint32_t image, unsigned failures, int reset) {
    pinMode(9, INPUT_PULLUP);
    char name[30];
    snprintf(name, sizeof(name), "C3-Repair-%08lx", (unsigned long)image);
    const uint32_t start = millis();
    bool active = false;
#ifdef HAXEL_BLU
    if (BLE.begin(String(name))) {
        active = bool(BLE.getAdvertising().start());
    }
#else
    WiFi.persistent(false);
    WiFi.mode(WIFI_AP);
#ifdef STARTUP_ASYNC_SERVER
    auto& repairServer = STARTUP_ASYNC_SERVER;
#else
    WiFiServer repairServer(80);
#endif
    active = WiFi.softAP(name);
    if (active) {
#ifdef STARTUP_ASYNC_SERVER
        repairServer.on("/", HTTP_GET, [image, failures, reset](AsyncWebServerRequest* request) {
            char description[220];
            snprintf(description, sizeof(description), "C3-Repair-%08lx\nEarly failures %u\nReset code %d\n"
                "Hardware initialization skipped. Repair over USB or hold BOOT for 3 seconds and release to retry.",
                (unsigned long)image, failures, reset);
            request->send(200, "text/plain", description);
        });
#endif
        repairServer.begin();
    }
#endif
    uint32_t pressed = 0;
    for (;;) {
        const uint32_t now = millis();
        if (active && now - start >= 300000u) {
#ifdef HAXEL_BLU
            BLE.end(true);
#else
#ifdef STARTUP_ASYNC_SERVER
            repairServer.end();
#else
            repairServer.stop();
#endif
            WiFi.mode(WIFI_OFF);
#endif
            active = false;
        }
#if !defined(HAXEL_BLU) && !defined(STARTUP_ASYNC_SERVER)
        if (active) {
            auto client = repairServer.available();
            if (client) {
                client.printf("HTTP/1.1 200 OK\r\nContent-Type: text/plain\r\nConnection: close\r\n\r\n"
                    "%s\nEarly failures %u\nReset code %d\nHardware initialization skipped. "
                    "Repair over USB or hold BOOT for 3 seconds and release to retry.\n",
                    name, failures, reset);
                client.stop();
            }
        }
#endif
        if (digitalRead(9) == LOW) {
            if (!pressed) {
                pressed = now;
            }
        } else {
            if (pressed && now - pressed >= 3000u) {
                ESP.restart();
            }
            pressed = 0;
        }
        delay(20);
    }
}
}
