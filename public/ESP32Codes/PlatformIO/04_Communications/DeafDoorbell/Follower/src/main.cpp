#include "../../../../00_SharedCode/StartupHealth/src/FieldTrace.h"
#include "FollowerRadio.h"
#include "PairingButton.h"
#include "DoorbellReboot.h"

// ============================================================
//  DeafDoorbell - Follower Node (Firmware v3.2 Low-Latency)
//  - Shared protocol header via ../shared/DoorbellProtocol.h
//  - WIFI_PS_NONE (zero modem sleep) for ~1ms ESP-NOW wake time
//  - Non-blocking onDataRecv callback (0ms haptic trigger + Frame 0 render)
//  - Phase-aligned FastLED patterns (100% immediate initial flash)
//  - Store-and-forward mesh relay with TTL hop limiting
// ============================================================
unsigned long lastHeartbeatMs = 0;
bool heartbeatState = false;

void setup() {
    startLoopWatchdog();
    C3_TRACE(Serial.begin(115200));
    C3_TRACE(Serial.setTxTimeoutMs(0)); // Never block if running headless on USB power brick
    DEBUG_PRINTF("Boot reset reason %d\n", esp_reset_reason());

    pinMode(ONBOARD_LED, OUTPUT);
    digitalWrite(ONBOARD_LED, HIGH);

    pinMode(BOOT_PIN, INPUT_PULLUP);

#ifndef REPEATER_ONLY
    pinMode(MOTOR_PIN, OUTPUT);
    digitalWrite(MOTOR_PIN, LOW);

    pinMode(LED_PIN, OUTPUT);
    digitalWrite(LED_PIN, LOW);
    FastLED.setBrightness(160);
    fill_solid(leds, LED_COUNT, CRGB::Black);
    showMatrix();
#endif

    // Wi-Fi Station mode locked to Channel 1. No stored network, so the radio does not scan.
    WiFi.persistent(false);
    WiFi.setAutoReconnect(false);
    if (!WiFi.mode(WIFI_STA)) {
        delay(3000);
        ESP.restart();
    }
    WiFi.disconnect(false, true);
    esp_wifi_scan_stop();
    esp_wifi_set_channel(1, WIFI_SECOND_CHAN_NONE);
    esp_wifi_set_ps(WIFI_PS_NONE);
    WiFi.macAddress(myMac);

    loadSettings();
    doorbellReboot::State saved{};
    doorbellReboot::controller.begin(saved);
    pairingModeStartMs = millis();

    tryInitEspNow();

#ifdef REPEATER_ONLY
    DEBUG_PRINTLN("\n=== DeafDoorbell Repeater Online (Channel 1, no matrix) ===");
#else
    DEBUG_PRINTLN("\n=== DeafDoorbell Follower v3.2 Online (Low-Latency Mode, Channel 1) ===");
#endif
}

void loop() {
    esp_task_wdt_reset();
    delay(1); // Give the single-core idle task time to run.
    unsigned long now = millis();

    serviceRadioLock(now);
    serviceEspNowLink(now);

    // 1. Immediately apply any newly arrived ESP-NOW alert (Frame 0 rendered at 0ms!)
    if (newAlertPending) {
        applyLatchedAlert(now);
    }

    // 2. Service pending mesh relays
    serviceMeshRelay(now);

    // 3. Service deferred pairing offers
    servicePairOffer();

    // 4. Check Boot Button for 3-second hold (Reset pairing)
    serviceBootButton(now);

    // 5. Paired presence beat. One broadcast, no retry, skipped during an alert.
    now = millis();
    serviceHeartbeat();
    const bool busy = !isPaired || bootPressed || isFlashing || newAlertPending ||
        pairOfferPending || relayPending || matrixBlankPending;
    doorbellReboot::service(busy, espNowReady, 0);

#ifdef REPEATER_ONLY
    if (repeaterLedOff.dueMs && repeaterLedOff.consume(uptimeMs())) {
        if (isPaired) digitalWrite(ONBOARD_LED, HIGH);
    }
#endif

    // 6. Render ongoing Doorbell Alert, Pairing Mode, or Idle Heartbeat
    if (isFlashing) {
        if (now - alertStartMs >= currentDuration) {
            stopAlert();
        } else {
            serviceHapticMotor(now);
            renderAlertFrame(now, false);
        }
    } else if (matrixBlankPending) {
        fill_solid(leds, LED_COUNT, CRGB::Black);
        showMatrix();
    } else if (!isPaired) {
        servicePairingMode(now);
    } else if (now - lastHeartbeatMs >= HEARTBEAT_INTERVAL_MS) {
        heartbeatState = !heartbeatState;
        digitalWrite(ONBOARD_LED, heartbeatState ? LOW : HIGH);
        lastHeartbeatMs = now;
    }
}
