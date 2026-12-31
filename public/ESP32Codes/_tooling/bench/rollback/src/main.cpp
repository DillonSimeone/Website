// Dedicated spare only. No portal, filesystem, peripherals or saved network configuration.
#include <Arduino.h>
#include <WiFi.h>
#include <C3Startup.h>
#include <mbedtls/sha256.h>

static const esp_partition_t* current;
static const esp_partition_t* other;

static int statusOf(const esp_partition_t* part) {
    esp_ota_img_states_t state;
    return part && esp_ota_get_state_partition(part, &state) == ESP_OK ? int(state) : -1;
}

static void report(const char* phase) {
    Serial.printf("@OTA %s %s %d %d ", phase, current->label, statusOf(current), statusOf(other));
    for (auto byte : esp_ota_get_app_description()->app_elf_sha256) {
        Serial.printf("%02x", byte);
    }
    Serial.println();
}

#ifndef TRIAL_IMAGE
static bool receiveImage(Stream& stream, size_t length, const uint8_t* expected) {
    esp_ota_handle_t handle;
    if (!length || length > other->size || esp_ota_begin(other, length, &handle) != ESP_OK) {
        return false;
    }
    static uint8_t block[2048];
    mbedtls_sha256_context hash;
    mbedtls_sha256_init(&hash);
    bool ok = mbedtls_sha256_starts_ret(&hash, 0) == 0;
    const uint32_t startMs = millis();
    while (ok && length && millis() - startMs < 90000) {
        const size_t got = stream.readBytes(block, std::min(length, sizeof(block)));
        ok = got && mbedtls_sha256_update_ret(&hash, block, got) == 0 &&
             esp_ota_write(handle, block, got) == ESP_OK;
        length -= got;
    }
    uint8_t actual[32];
    ok = ok && !length && mbedtls_sha256_finish_ret(&hash, actual) == 0 && !memcmp(actual, expected, 32);
    mbedtls_sha256_free(&hash);
    if (!ok) {
        esp_ota_abort(handle);
        return false;
    }
    return esp_ota_end(handle) == ESP_OK && esp_ota_set_boot_partition(other) == ESP_OK;
}

static bool trial() {
    Serial.setTimeout(3000);
    String mode = Serial.readStringUntil('\n');
    String ssid = Serial.readStringUntil('\n');
    String password = Serial.readStringUntil('\n');
    uint32_t length;
    uint8_t expected[32];
    if (Serial.readBytes(reinterpret_cast<char*>(&length), 4) != 4 ||
        Serial.readBytes(reinterpret_cast<char*>(expected), 32) != 32) {
        return false;
    }
    if (mode == "USB") {
        Serial.println("@USB");
        return receiveImage(Serial, length, expected);
    }
    if (mode != "LAN" || !ssid.length()) {
        return false;
    }
    WiFi.persistent(false);
    WiFi.mode(WIFI_STA);
    WiFi.begin(ssid.c_str(), password.c_str());
    const uint32_t startMs = millis();
    while (!WiFi.isConnected() && millis() - startMs < 20000) {
        delay(50);
    }
    if (!WiFi.isConnected()) {
        Serial.println("@NO_LAN");
        return false;
    }
    WiFiServer server(35187);
    server.begin();
    Serial.printf("@LAN %s\n", WiFi.localIP().toString().c_str());
    while (millis() - startMs < 40000) {
        WiFiClient client = server.available();
        if (client) {
            client.setTimeout(5);
            return receiveImage(client, length, expected);
        }
        delay(10);
    }
    return false;
}
#endif

void setup() {
    Serial.begin(115200);
    current = esp_ota_get_running_partition();
    other = esp_ota_get_next_update_partition(nullptr);
    startupHealth::begin();
}

void loop() {
    delay(20);
    static uint32_t lastMs;
    const bool tick = millis() - lastMs >= 1000;
    if (tick) {
        lastMs = millis();
    }
#ifdef TRIAL_IMAGE
    // Never explicitly invalidate B. The bootloader must handle the unconfirmed reset.
    if (tick) {
        report(startupHealth::pending && startupHealth::fallback ? "PENDING" : "UNSAFE");
    }
    if (startupHealth::pending && startupHealth::fallback && millis() >= 5000) {
        Serial.flush();
        esp_restart();
    }
#else
    startupHealth::service(true, millis());
    if (!startupHealth::finished) {
        return;
    }
    // Standard boot_app0 starts app0 with an undefined state. Install the same
    // verified application into app1 over OTA to establish a VALID fallback.
    if (tick) {
        report("READY");
    }
    if (Serial.available()) {
        const bool ok = trial();
        WiFi.mode(WIFI_OFF);
        if (ok) {
            report("STAGED");
            Serial.flush();
            esp_restart();
        }
        Serial.println("@FAILED");
    }
#endif
}
