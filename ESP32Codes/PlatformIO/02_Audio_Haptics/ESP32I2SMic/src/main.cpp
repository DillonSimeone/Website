#include <Arduino.h>
#include <driver/i2s.h>
#include <arduinoFFT.h>
// ===== CHOOSE YOUR LED LIBRARY =====
#define USE_ADAFRUIT
// #define USE_FASTLED

// ===== LED CONFIGURATION =====
#define LED_PIN     13
#define LED_COUNT   64
#define LED_BRIGHTNESS 128

// ===== I2S CONFIGURATION =====
#define I2S_SD   16
#define I2S_SCK  4
#define I2S_WS   15
#define I2S_PORT I2S_NUM_0
#define MIC_SEL  2

#include <SpectrumPixels.h>

void setup() {
    Serial.begin(115200);
    delay(500);
    spectrum16::setupI2SMic();
    spectrum16::ledSetup();
}

void loop() {
    spectrum16::analyzeFreq(true);
    spectrum16::ledFreqAmp();
}
