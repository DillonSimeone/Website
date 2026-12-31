#include <Arduino.h>
#include <driver/i2s.h>
#include <arduinoFFT.h>
// ===== CHOOSE YOUR LED LIBRARY =====
#define USE_ADAFRUIT
// #define USE_FASTLED

// ===== LED CONFIGURATION =====
#define LED_PIN     8
#define LED_COUNT   60
#define LED_BRIGHTNESS 128

// ===== I2S CONFIGURATION =====
#define I2S_SD   1
#define I2S_SCK  2
#define I2S_WS   4
#define I2S_PORT I2S_NUM_0
#define MIC_SEL  3

#include <SpectrumPixels.h>
#include "ThresholdPortal.h"

void setup() {
    Serial.begin(115200);
    delay(500);
    spectrum16::setupI2SMic();
    spectrum16::ledSetup();
    setupCaptivePortal();
}

void loop() {
    spectrum16::analyzeFreq(false);
    spectrum16::ledFreqAmp();
    for (int i = 0; i < sizeof(motorPins)/sizeof(motorPins[0]); i++) {
        motorControl(motorPins[i], motorThresholds[i]);
    }
    updateWebPortal();
}
