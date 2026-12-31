#pragma once
#include <mbedtls/sha256.h>

// Sample the inactive slot only while the sender is paused at a sector boundary.
static void checkPrefix(size_t bytes) {
    const auto* slot = esp_ota_get_next_update_partition(nullptr);
    uint8_t first[16];
    if (!slot || bytes < 4096 || bytes > slot->size || bytes % 4096 ||
            esp_partition_read(slot, 0, first, sizeof(first)) != ESP_OK) {
        return;
    }
    static uint8_t page[1024];
    mbedtls_sha256_context ctx;
    mbedtls_sha256_init(&ctx);
    bool ok = mbedtls_sha256_starts_ret(&ctx, 0) == 0;
    for (size_t i = sizeof(first); ok && i < bytes; i += sizeof(page)) {
        const size_t count = std::min(sizeof(page), bytes - i);
        ok = esp_partition_read(slot, i, page, count) == ESP_OK &&
             mbedtls_sha256_update_ret(&ctx, page, count) == 0;
        delay(1);
    }
    uint8_t digest[32];
    ok = ok && mbedtls_sha256_finish_ret(&ctx, digest) == 0;
    mbedtls_sha256_free(&ctx);
    if (ok) {
        Serial.printf("\n@PREFIX %s %u %u ", slot->label, bytes, first[0]);
        for (auto b : digest) {
            Serial.printf("%02x", b);
        }
        Serial.println();
    }
}

static void otaTrial() {
    static uint32_t last = 0;
    static uint32_t opened = 0;
    if (millis() - last >= 500) {
        last = millis();
        Serial.printf("\n@SLOT %s %s %u %u %u %u %u\n", esp_ota_get_running_partition()->label,
                      esp_ota_get_boot_partition()->label, startupHealth::finished, g_otaInProgress,
                      Update.isRunning(), Update.progress(), renderedFrames.load());
    }
    if (opened && millis() - opened > 180000 && !g_otaInProgress && !g_pendingReboot) {
        esp_restart();
    }
    if (!startupHealth::finished || !Serial.available()) {
        return;
    }
    const String cmd = Serial.readStringUntil('\n');
    if (cmd.startsWith("PREFIX ")) {
        checkPrefix(cmd.substring(7).toInt());
    } else if (!opened && cmd == "WIFI-TRIAL") {
        const String ssid = Serial.readStringUntil('\n');
        const String password = Serial.readStringUntil('\n');
        const String path = Serial.readStringUntil('\n');
        if (path.length() != 32 || !ssid.length()) {
            return;
        }
        WiFi.persistent(false);
        WiFi.mode(WIFI_STA);
        WiFi.begin(ssid.c_str(), password.c_str());
        const uint32_t started = millis();
        while (!WiFi.isConnected() && millis() - started < 20000) {
            delay(50);
        }
        if (WiFi.isConnected()) {
            trialPath = "/" + path;
            registerOtaRoutes();
            server.begin();
            opened = millis();
            Serial.printf("\n@ADDRESS %s\n", WiFi.localIP().toString().c_str());
        } else {
            WiFi.mode(WIFI_OFF);
            Serial.println("\n@NO_LAN");
        }
    }
}
