#include <FieldTrace.h>
#include "Application.h"
#ifdef HAXEL_WIFI
#include <esp_wifi.h>
#include <WiFi.h>
#include <ESPmDNS.h>
#endif
#if HAXEL_FEATURE_MESH || HAXEL_FEATURE_MESH_MASTER || HAXEL_FEATURE_MESH_FOLLOWER
#include "../mesh/MeshMaster.h"
#include "../mesh/MeshFollower.h"
#include "../mesh/MeshProtocol.h"
#endif

namespace haxel::app {

#ifdef HAXEL_WIFI
bool bringUpWifi() {
    WiFi.persistent(false);
    WiFi.setHostname(gConfig.hostname().c_str());
    if (gConfig.meshRole() != MeshRole::MASTER && gConfig.staEnabled() && !gConfig.staSsid().isEmpty()) {
        gStatusLed.breathing();
        WiFi.mode(WIFI_STA);
        esp_wifi_set_ps(WIFI_PS_NONE);
        WiFi.setTxPower(WIFI_POWER_8_5dBm);
        C3_TRACE(Serial.printf("\n\n>>> Connecting to WiFi SSID: '%s' <<<\n\n", gConfig.staSsid().c_str()));
        WiFi.begin(gConfig.staSsid().c_str(), gConfig.staPass().c_str());
        const uint32_t startMs = millis(); // 8 seconds connection timeout
        while (WiFi.status() != WL_CONNECTED && millis() - startMs < 8000) {
            delay(50);
        }
        if (WiFi.status() == WL_CONNECTED) {
            C3_TRACE(Serial.printf("\n\n>>> WiFi CONNECTED! Local IP: %s <<<\n\n", WiFi.localIP().toString().c_str()));
            gStatusLed.connected();
            return true;
        }
    }
    WiFi.disconnect(true, true);
    WiFi.mode(WIFI_OFF);
    delay(100);
    WiFi.mode(WIFI_AP);
    esp_wifi_set_ps(WIFI_PS_NONE);
    WiFi.setTxPower(WIFI_POWER_19_5dBm); // Restoring standard Tx Power so the AP signal is strong/visible
    IPAddress apIP(192, 168, 4, 1);
    WiFi.softAPConfig(apIP, apIP, IPAddress(255, 255, 255, 0));
#if HAXEL_FEATURE_MESH || HAXEL_FEATURE_MESH_MASTER
    if (gConfig.meshRole() == MeshRole::MASTER) {
        // Lock SoftAP to the mesh channel so ESP-NOW peers stay aligned.
        WiFi.softAP(gConfig.apSsid().c_str(), nullptr, mesh::kMeshChannel);
        C3_TRACE(Serial.printf("\n\n>>> MESH MASTER AP on channel %u. SSID: '%s' <<<\n\n",
                      mesh::kMeshChannel, gConfig.apSsid().c_str()));
    } else {
        WiFi.softAP(gConfig.apSsid().c_str());
        C3_TRACE(Serial.printf("\n\n>>> Running in AP Mode. SSID: '%s', softAP IP: %s <<<\n\n", gConfig.apSsid().c_str(), WiFi.softAPIP().toString().c_str()));
    }
#else
    WiFi.softAP(gConfig.apSsid().c_str());
    C3_TRACE(Serial.printf("\n\n>>> Running in AP Mode. SSID: '%s', softAP IP: %s <<<\n\n", gConfig.apSsid().c_str(), WiFi.softAPIP().toString().c_str()));
#endif
    gStatusLed.apMode();
    return false;
}
static uint32_t lastStaRetryMs;
#endif

void beginTransport() {
#ifdef HAXEL_BLU
    gBle.begin(&gEngine, &gConfig, &gStatusLed);
#endif
#ifdef HAXEL_WIFI
#if HAXEL_FEATURE_MESH || HAXEL_FEATURE_MESH_FOLLOWER
    if (gConfig.meshRole() == MeshRole::FOLLOWER) {
        mesh::MeshFollower::instance().begin(&gEngine, &gConfig);
    } else
#endif
    {
        const bool staConnected = bringUpWifi();
#if HAXEL_FEATURE_MESH || HAXEL_FEATURE_MESH_MASTER
        if (gConfig.meshRole() == MeshRole::MASTER) {
            mesh::MeshMaster::instance().begin(&gEngine, &gConfig,
                                               gConfig.audioEnabled() ? &gAudio : nullptr);
        }
#endif
        gWeb.begin(&gEngine, &gConfig, &gAudio);
        if (!staConnected) {
            gPortal.begin(WiFi.softAPIP());
        }

        if (MDNS.begin(gConfig.hostname().c_str())) {
            MDNS.addService("haxel", "tcp", 80);
            MDNS.addService("wled", "tcp", 80);        // WLED-compat discovery
            MDNS.addServiceTxt("haxel", "tcp", "version", kVersion);
            MDNS.addServiceTxt("haxel", "tcp", "driver",
                               gDriver ? gDriver->name() : "none");
            if (gConfig.meshRole() == MeshRole::MASTER) {
                MDNS.addServiceTxt("haxel", "tcp", "role", "master");
            }
        }
    }
    lastStaRetryMs = millis();
#endif
}

void pumpTransport() {
#ifdef HAXEL_WIFI
    if (gConfig.meshRole() != MeshRole::FOLLOWER) {
        gPortal.pump();
    }
#endif
#ifdef HAXEL_BLU
    gBle.pump();
#endif
#if HAXEL_FEATURE_MESH || HAXEL_FEATURE_MESH_MASTER || HAXEL_FEATURE_MESH_FOLLOWER
    if (gConfig.meshRole() == MeshRole::MASTER) {
        mesh::MeshMaster::instance().tick();
    } else if (gConfig.meshRole() == MeshRole::FOLLOWER) {
        mesh::MeshFollower::instance().tick();
    }
#endif
}

void broadcastState() {
#ifdef HAXEL_WIFI
    if (gConfig.meshRole() != MeshRole::FOLLOWER) {
        gWeb.broadcastState();
    }
#endif
#ifdef HAXEL_BLU
    gBle.broadcastState();
#endif
}

void serviceRadio(bool checkPower) {
#ifdef HAXEL_WIFI
    if (checkPower) {
        wifi_ps_type_t ps = WIFI_PS_NONE;
        if (esp_wifi_get_ps(&ps) == ESP_OK && ps != WIFI_PS_NONE) {
            esp_wifi_set_ps(WIFI_PS_NONE);
        }
    }
    if (gConfig.meshRole() == MeshRole::STANDALONE) {
        if (WiFi.getMode() == WIFI_STA && WiFi.status() != WL_CONNECTED) {
            // STA dropped, raise AP fallback alongside.
            WiFi.mode(WIFI_AP_STA);
            IPAddress apIP(192, 168, 4, 1);
            WiFi.softAPConfig(apIP, apIP, IPAddress(255, 255, 255, 0));
            WiFi.softAP(gConfig.apSsid().c_str());
            gStatusLed.apMode();
            gPortal.begin(WiFi.softAPIP());
            lastStaRetryMs = millis();
        } else if (WiFi.getMode() == WIFI_AP_STA) {
            if (WiFi.status() == WL_CONNECTED) {
                // Successfully reconnected! Go back to pure STA mode.
                WiFi.mode(WIFI_STA);
                WiFi.softAPdisconnect(true);
                gStatusLed.connected();
                gPortal.end();
            } else if (millis() - lastStaRetryMs > 15000 && WiFi.softAPgetStationNum() == 0) {
                // Retry connecting to STA every 15 seconds
                lastStaRetryMs = millis();
                if (gConfig.staEnabled() && !gConfig.staSsid().isEmpty()) {
                    log_i("Watchdog: Retrying WiFi STA connection...");
                    WiFi.begin(gConfig.staSsid().c_str(), gConfig.staPass().c_str());
                }
            }
        }
    }
#else
    (void)checkPower;
#endif
}
} // namespace haxel::app
