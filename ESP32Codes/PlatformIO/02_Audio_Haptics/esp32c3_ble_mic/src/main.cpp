#include <Arduino.h>
#include "BleStream.h"
#include "MicCapture.h"

void setup() {
    prepareMicGround();
    Serial.begin(115200);
    delay(500);
    Serial.println("Starting ESP32-C3 BLE Mic (DMA + IMA-ADPCM)...");
    const bool adcReady = beginCapture();
    if (!beginStream()) {
        Serial.println("BLE queue or task creation failed");
        return;
    }
    if (adcReady && !startCaptureTask()) {
        Serial.println("ADC task creation failed");
    }
}

void loop() {
    vTaskDelay(pdMS_TO_TICKS(1000));
}
