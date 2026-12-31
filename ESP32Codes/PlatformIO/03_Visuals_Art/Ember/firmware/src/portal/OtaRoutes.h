#include <FieldTrace.h>
#pragma once

#include "UpdatePage.h"

static void registerOtaRoutes() {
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
#if defined(CONFIG_IDF_TARGET_ESP32C3)
                // Allow a slow sender to resume. Disconnect cleanup still runs
                // before the 30-second application inactivity deadline.
                r->client()->setRxTimeout(20);
#endif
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
                C3_TRACE(Serial.printf("OTA Update Start: %s\n", filename.c_str()));
                if (!Update.begin(UPDATE_SIZE_UNKNOWN)) {
                    C3_TRACE(Update.printError(Serial));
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
                    C3_TRACE(Update.printError(Serial));
                    Update.abort();
                    g_otaUploadSeen = false;
                    g_otaInProgress = false;
                    g_otaOwner = nullptr;
                }
            }
            if (final) {
                if (Update.isRunning() && Update.end(true)) {
                    g_otaUploadFinished = true;
                    C3_TRACE(Serial.printf("OTA Update Success: %uB\n", (unsigned)(index + len)));
                } else {
                    if (Update.isRunning()) Update.abort();
                    C3_TRACE(Update.printError(Serial));
                    g_otaUploadSeen = false;
                    g_otaInProgress = false;
                    g_otaOwner = nullptr;
                }
            }
        }
    );
}
