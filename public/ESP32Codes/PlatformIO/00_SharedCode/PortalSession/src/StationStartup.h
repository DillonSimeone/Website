#include "../../StartupHealth/src/FieldTrace.h"
#pragma once
#include <Arduino.h>
#include <WiFi.h>
#include "PortalSession.h"

namespace portalSession {

struct SerialProgress {
    uint32_t nowMs() const {
        return millis();
    }

    bool connected() const {
        return WiFi.status() == WL_CONNECTED;
    }

    void wait(uint32_t intervalMs) const {
        delay(intervalMs);
        C3_TRACE(Serial.print('.'));
    }
};

inline bool startStation(const char* ssid, const char* pass, uint32_t timeoutMs, uint32_t intervalMs) {
    WiFi.mode(WIFI_STA);
    SerialProgress progress;
    const bool connected = join(WiFi, progress, ssid, pass, timeoutMs, intervalMs);
    C3_TRACE(Serial.println());
    return connected;
}

} // namespace portalSession
