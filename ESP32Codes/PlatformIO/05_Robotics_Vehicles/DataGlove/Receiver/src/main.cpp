#include <WiFi.h>
#include <EspNowReceive.h>
#include <GloveIO.h>

#if defined(CONFIG_IDF_TARGET_ESP32C3)
static constexpr uint8_t pins[] = {3, 4, 5, 6};
#else
static constexpr uint8_t pins[] = {5, 23, 22, 21};
#endif
static glove::Motors motors(pins);
static portMUX_TYPE lock = portMUX_INITIALIZER_UNLOCKED;
static uint8_t pending = 0;

static void receivePacket(const uint8_t*, const uint8_t* data, int length) {
    glove::Packet packet;
    if (!glove::decode(data, length, packet)) {
        return;
    }
    uint8_t triggers = 0;
    for (int i = 0; i < 4; ++i) {
        if (packet.finger[i]) {
            triggers |= 1u << i;
        }
    }
    portENTER_CRITICAL(&lock);
    pending |= triggers;
    portEXIT_CRITICAL(&lock);
}

void setup() {
    motors.begin();
    Serial.begin(9600);
    WiFi.mode(WIFI_STA);
    if (esp_now_init() != ESP_OK || espNowReceive::listen<receivePacket>() != ESP_OK) {
        Serial.println("ESP-NOW receive setup failed");
    }
}

void loop() {
    portENTER_CRITICAL(&lock);
    const uint8_t triggers = pending;
    pending = 0;
    portEXIT_CRITICAL(&lock);
    const uint32_t nowMs = millis();
    for (int i = 0; i < 4; ++i) {
        if (triggers & (1u << i)) {
            motors.trigger(i, nowMs);
        }
    }
    motors.service(nowMs);
}
