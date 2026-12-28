#pragma once
#include <Arduino.h>
#include <WiFi.h>
#include <ESPmDNS.h>
#include <ArduinoOTA.h>
#include <esp_wifi.h>
#include <esp_system.h>

namespace shared_wifi {

const char* resetReasonLabel(int r);

struct StaConfig {
    const char* ssid = "";
    const char* pass = "";
    const char* hostname = "esp32";
    uint32_t attemptTimeoutMs = 7000;
    uint8_t maxAttempts = 3;
};

class StaMonitor {
public:
    bool connect(const StaConfig& cfg);
    void service(unsigned long now, const char* ssid, const char* hostname, bool enabled, bool apMode);
    bool wasConnected() const { return wasConnected_; }

private:
    bool wasConnected_ = false;
    uint32_t lastRetryMs_ = 0;
    static constexpr uint32_t kRetryIntervalMs = 15000;
};

} // namespace shared_wifi
