#include "../../../../00_SharedCode/StartupHealth/src/FieldTrace.h"
#include <esp_timer.h>
#include <C3BootReport.h>
#include <Arduino.h>
#include <WiFi.h>
#include <I2sAudioInput.h>
#include <EspNowPeer.h>
#include "LeaderPortal.h"

constexpr int clockPin = 1;
constexpr int selectPin = 2;
constexpr int wordSelectPin = 3;
constexpr int dataPin = 0;
constexpr int groundPin = 4;
constexpr int buttonPin = 9;
constexpr int ledPin = 8;
constexpr int ledChannel = 0;
static const uint8_t destination[] = {255, 255, 255, 255, 255, 255};
static Config config;
static LeaderEngine engine;
static bool ready = false;

void setup() {
    C3_TRACE(Serial.begin(115200));
    delay(1000);
    pinMode(groundPin, OUTPUT);
    digitalWrite(groundPin, LOW);
    pinMode(selectPin, OUTPUT);
    digitalWrite(selectPin, LOW);
    pinMode(buttonPin, INPUT_PULLUP);
    loadConfig(config);
    ledcSetup(ledChannel, 5000, 8);
    ledcAttachPin(ledPin, ledChannel);
    ledcWrite(ledChannel, 255);
    WiFi.mode(WIFI_AP_STA);
    setupWebUI(config, engine);
    if (esp_now_init() != ESP_OK || espNowPeer::addStationPeer(destination) != ESP_OK) {
        C3_TRACE(Serial.println("ESP-NOW setup failed"));
        return;
    }
    const i2sAudioInput::Config mic = {
        I2S_NUM_0, clockPin, wordSelectPin, dataPin,
        LeaderEngine::sampleRateHz, 2, 128, I2S_CHANNEL_FMT_ONLY_LEFT
    };
    ready = i2sAudioInput::begin(mic) == ESP_OK;
    if (!ready) {
        C3_TRACE(Serial.println("I2S microphone setup failed"));
    }
}

void loop() {
    static uint32_t packets = 0;
    const uint32_t reportMs = millis();
    if (c3Boot::due(reportMs)) {
        c3Boot::report("wireless-leader", reportMs, packets, ready ? "ok" : "boot-failed");
    }
    servicePortal(digitalRead(buttonPin) == HIGH, millis());
    if (!ready) {
        delay(100);
        return;
    }
    int32_t samples[64];
    size_t bytesRead = 0;
    const auto result = i2s_read(I2S_NUM_0, samples, sizeof(samples), &bytesRead, portMAX_DELAY);
    if (result != ESP_OK || bytesRead > sizeof(samples)) {
        return;
    }
    const uint64_t nowMs = esp_timer_get_time() / 1000ULL;
    HapticMessage packet;
    if (!engine.process(samples, bytesRead / sizeof(samples[0]), nowMs, config, packet)) {
        return;
    }
    if (esp_now_send(destination, reinterpret_cast<const uint8_t*>(&packet), sizeof(packet)) == ESP_OK) {
        ++packets;
    }
    const uint8_t duty = packet.channels[0].intensity;
    ledcWrite(ledChannel, 255 - duty);
    static uint64_t lastLogMs = 0;
    if (nowMs - lastLogMs > 200) {
        C3_TRACE(Serial.printf("MAD: %.1f | LP: %.1f | Duty: %d | Freq: %.1f Hz | Transient: %s\n",
                      engine.currentMAD, engine.levelLP, duty, engine.currentFreq,
                      engine.transient(nowMs) ? "YES" : "NO"));
        lastLogMs = nowMs;
    }
}
