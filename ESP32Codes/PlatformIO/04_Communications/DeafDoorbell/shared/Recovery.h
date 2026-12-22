#pragma once
#include <Arduino.h>
#include <esp_task_wdt.h>
#include <esp_now.h>
#include <esp_wifi.h>
#include "DoorbellProtocol.h"

static_assert(sizeof(LegacyDoorbellMsg) == 6 && sizeof(DoorbellPacket) == 19,
              "Doorbell broadcast layout changed");

inline void startLoopWatchdog() {
    ESP_ERROR_CHECK(esp_task_wdt_init(5, true));
    if (esp_task_wdt_status(nullptr) != ESP_OK) {
        ESP_ERROR_CHECK(esp_task_wdt_add(nullptr));
    }
}

inline bool espNowReady = false;
inline unsigned long lastEspNowAttemptMs = 0;
inline uint8_t radioFailures = 0;

inline void invalidateRadio() {
    if (espNowReady) {
        lastEspNowAttemptMs = millis() - 3000UL; // Retry before the next burst copy.
    }
    espNowReady = false;
    esp_now_deinit();
    if (++radioFailures >= 10) {
        ESP.restart();
    }
}

inline bool lockRadioChannel() {
    uint8_t primary = 0;
    wifi_second_chan_t second = WIFI_SECOND_CHAN_NONE;
    wifi_ps_type_t ps = WIFI_PS_NONE;
    if (esp_wifi_get_channel(&primary, &second) != ESP_OK ||
        primary != 1 || second != WIFI_SECOND_CHAN_NONE) {
        if (esp_wifi_set_channel(1, WIFI_SECOND_CHAN_NONE) != ESP_OK) {
            return false;
        }
    }
    return (esp_wifi_get_ps(&ps) == ESP_OK && ps == WIFI_PS_NONE) ||
           esp_wifi_set_ps(WIFI_PS_NONE) == ESP_OK;
}

inline bool startRadio(wifi_interface_t interfaceId, esp_now_recv_cb_t receive) {
    lastEspNowAttemptMs = millis();
    esp_now_peer_info_t peer = {};
    memcpy(peer.peer_addr, ESPNOW_BROADCAST_MAC, 6);
    peer.channel = 1;
    peer.ifidx = interfaceId;
    if (!lockRadioChannel() || esp_now_init() != ESP_OK ||
        esp_now_register_recv_cb(receive) != ESP_OK ||
        esp_now_add_peer(&peer) != ESP_OK) {
        invalidateRadio();
        return false;
    }
    espNowReady = true;
    return true;
}

inline void serviceRadioLock(unsigned long now) {
    if (!espNowReady || now - lastEspNowAttemptMs < 30000UL) {
        return;
    }
    lastEspNowAttemptMs = now;
    if (!lockRadioChannel() || !esp_now_is_peer_exist(ESPNOW_BROADCAST_MAC)) {
        invalidateRadio();
    } else {
        radioFailures = 0;
    }
}

inline esp_err_t sendRadioPacket(const uint8_t *mac, const uint8_t *data, size_t len) {
    esp_err_t result = esp_now_send(mac, data, len);
    // A full TX queue can drop a burst copy without losing the link.
    if (result == ESP_ERR_ESPNOW_NOT_INIT || result == ESP_ERR_ESPNOW_IF ||
        (result == ESP_ERR_ESPNOW_NOT_FOUND && !memcmp(mac, ESPNOW_BROADCAST_MAC, 6))) {
        invalidateRadio();
    }
    return result;
}
