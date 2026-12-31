#include "../../../00_SharedCode/StartupHealth/src/FieldTrace.h"
#pragma once
#include <Arduino.h>
#include <WiFi.h>
#include <EspNowPeer.h>
#include "PiezoChange.h"

class PiezoSender {
    const uint8_t (&address)[6];
    const int pin;
    PiezoChange change;
    bool ready = false;

public:
    PiezoSender(const uint8_t (&receiver)[6], int inputPin) : address(receiver), pin(inputPin) {}

    void begin() {
        C3_TRACE(Serial.begin(115200));
        WiFi.mode(WIFI_STA);
        C3_TRACE(Serial.println("ESPNow Sender"));
        if (esp_now_init() != ESP_OK) {
            C3_TRACE(Serial.println("Error initializing ESP-NOW"));
            return;
        }
        if (espNowPeer::addStationPeer(address) != ESP_OK) {
            C3_TRACE(Serial.println("Failed to add peer"));
            return;
        }
        pinMode(pin, INPUT);
        ready = true;
    }

    void poll(uint32_t nowMs) {
        if (!ready || !change.due(nowMs)) {
            return;
        }
        const int value = analogRead(pin);
        C3_TRACE(Serial.print("Piezo Value: "));
        C3_TRACE(Serial.println(value));
        if (change.changed(value)) {
            const auto result = esp_now_send(address, reinterpret_cast<const uint8_t*>(&value), sizeof(value));
            C3_TRACE(Serial.println(result == ESP_OK ? "Message sent successfully" : "Error sending message"));
        }
    }
};
