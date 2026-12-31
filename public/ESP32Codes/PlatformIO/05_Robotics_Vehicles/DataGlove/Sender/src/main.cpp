#include <WiFi.h>
#include <EspNowPeer.h>
#include <GloveIO.h>

static const uint8_t broadcastAddress[] = {0x54, 0x32, 0x04, 0x09, 0xEE, 0x10};
static glove::Hand hand;
static bool ready = false;

void setup() {
    hand.begin();
    WiFi.mode(WIFI_STA);
    if (esp_now_init() != ESP_OK) {
        Serial.println("Error initializing ESP-NOW");
        return;
    }
    ready = espNowPeer::addStationPeer(broadcastAddress) == ESP_OK;
    if (!ready) {
        Serial.println("Failed to add peer");
    }
}

void loop() {
    if (hand.sample(millis(), false) && ready) {
        const auto* data = reinterpret_cast<const uint8_t*>(&hand.packet);
        const auto result = esp_now_send(broadcastAddress, data, sizeof(hand.packet));
        Serial.println(result == ESP_OK ? "Sent with success" : "Error sending the data");
    }
}
