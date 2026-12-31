#include "../../StartupHealth/src/FieldTrace.h"
#include "WifiPortalLite.h"

namespace shared_wifi {

const char* resetReasonLabel(int r) {
    switch (r) {
        case ESP_RST_POWERON:  return "poweron";
        case ESP_RST_EXT:      return "ext";
        case ESP_RST_SW:       return "sw";
        case ESP_RST_PANIC:    return "panic";
        case ESP_RST_INT_WDT:  return "int_wdt";
        case ESP_RST_TASK_WDT: return "task_wdt";
        case ESP_RST_WDT:      return "wdt";
        case ESP_RST_BROWNOUT: return "brownout";
#ifdef ESP_RST_USB
        case ESP_RST_USB:      return "usb";
#endif
        default:               return "other";
    }
}

bool StaMonitor::connect(const StaConfig& cfg) {
    if (!cfg.ssid || cfg.ssid[0] == '\0' || strcmp(cfg.ssid, "Home Wi-Fi") == 0) {
        return false;
    }

    WiFi.persistent(false);
    WiFi.mode(WIFI_STA);
    WiFi.setSleep(false);
    esp_wifi_set_ps(WIFI_PS_NONE);
    WiFi.setAutoReconnect(true);
    if (cfg.hostname && cfg.hostname[0] != '\0') {
        WiFi.setHostname(cfg.hostname);
    }

    C3_TRACE(Serial.printf("Connecting to %s (%u attempts max)...\n", cfg.ssid, (unsigned)cfg.maxAttempts));
    for (uint8_t attempt = 1; attempt <= cfg.maxAttempts; attempt++) {
        C3_TRACE(Serial.printf("Attempt %u...\n", (unsigned)attempt));
        WiFi.begin(cfg.ssid, cfg.pass ? cfg.pass : "");
        unsigned long start = millis();
        while (WiFi.status() != WL_CONNECTED && (millis() - start < cfg.attemptTimeoutMs)) {
            delay(100);
        }
        if (WiFi.status() == WL_CONNECTED) {
            wasConnected_ = true;
            C3_TRACE(Serial.print("STA "));
            C3_TRACE(Serial.println(WiFi.localIP()));
            return true;
        }
        if (attempt == 1) {
            int n = WiFi.scanNetworks(false, false);
            C3_TRACE(Serial.printf("WiFi scan: %d AP(s) found\n", n));
            bool targetSeen = false;
            for (int i = 0; i < n; i++) {
                String s = WiFi.SSID(i);
                C3_TRACE(Serial.printf("  [%d] %s (rssi=%d, ch=%d)\n",
                              i + 1, s.c_str(), WiFi.RSSI(i), WiFi.channel(i)));
                if (s == cfg.ssid) targetSeen = true;
            }
            if (!targetSeen) {
                C3_TRACE(Serial.printf("Target SSID '%s' not seen in 2.4GHz scan.\n", cfg.ssid));
            }
            WiFi.scanDelete();
        }
    }
    C3_TRACE(Serial.println("Connection failed. Falling back to AP mode."));
    return false;
}

void StaMonitor::service(unsigned long now, const char* ssid, const char* hostname, bool enabled, bool apMode) {
    if (!enabled || apMode || !ssid || ssid[0] == '\0') return;

    const bool connected = (WiFi.status() == WL_CONNECTED);
    if (connected) {
        if (!wasConnected_) {
            wasConnected_ = true;
            C3_TRACE(Serial.printf("[wifi] reconnected IP=%s\n", WiFi.localIP().toString().c_str()));
            MDNS.end();
            if (hostname && hostname[0] != '\0' && MDNS.begin(hostname)) {
                MDNS.addService("http", "tcp", 80);
                C3_TRACE(Serial.printf("mDNS: %s.local\n", hostname));
            }
            ArduinoOTA.end();
            ArduinoOTA.begin();
        }
        return;
    }

    if (wasConnected_) {
        wasConnected_ = false;
        lastRetryMs_ = now - kRetryIntervalMs;
        C3_TRACE(Serial.printf("[wifi] link lost, will retry '%s' every %lus\n",
                      ssid, (unsigned long)(kRetryIntervalMs / 1000)));
    }

    if ((uint32_t)(now - lastRetryMs_) >= kRetryIntervalMs) {
        lastRetryMs_ = now;
        C3_TRACE(Serial.printf("[wifi] reconnecting to %s...\n", ssid));
        WiFi.reconnect();
    }
}

} // namespace shared_wifi
