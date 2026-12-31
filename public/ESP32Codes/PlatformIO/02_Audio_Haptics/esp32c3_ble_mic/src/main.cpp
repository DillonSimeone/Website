#include "../../../00_SharedCode/StartupHealth/src/FieldTrace.h"
#include <Arduino.h>
#include "BleStream.h"
#include "MicCapture.h"

void setup() {
    prepareMicGround();
    C3_TRACE(Serial.begin(115200));
    delay(500);
    C3_TRACE(Serial.println("Starting ESP32-C3 BLE Mic (DMA + IMA-ADPCM)..."));
    const bool adcReady = beginCapture();
    if (!beginStream()) {
        C3_TRACE(Serial.println("BLE queue or task creation failed"));
        return;
    }
    if (adcReady && !startCaptureTask()) {
        C3_TRACE(Serial.println("ADC task creation failed"));
    }
}

void loop() {
    vTaskDelay(pdMS_TO_TICKS(1000));
}
