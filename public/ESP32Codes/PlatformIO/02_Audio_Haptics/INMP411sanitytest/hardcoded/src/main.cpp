#include <AudioProcessing.h>
#include <I2sAudioInput.h>
#include <Arduino.h>
#include <driver/i2s.h>

// --- PIN DEFINITIONS ---
#define I2S_SD      0
#define I2S_SCK     1
#define I2S_LR      2
#define I2S_WS      3
#define SOFT_GND    4
#define LED_PIN     8

// --- PWM SETTINGS ---
#define PWM_FREQ    5000
#define PWM_RES     8
#define PWM_CHAN    0

// --- I2S SETTINGS ---
#define SAMPLE_SIZE 1024
#define SAMPLE_RATE 16000

static bool micReady = false;

void setup_i2s() {
    const i2sAudioInput::Config mic = {
        I2S_NUM_0, I2S_SCK, I2S_WS, I2S_SD,
        SAMPLE_RATE, 8, 64, I2S_CHANNEL_FMT_ONLY_LEFT
    };
    if (i2sAudioInput::begin(mic) != ESP_OK) {
        Serial.println("I2S microphone setup failed");
        return;
    }
    micReady = true;
}

void setup() {
    Serial.begin(115200);
    delay(1000);
    Serial.println("INMP441 Sanity Test - Hardcoded");

    // Configure selection/ground pins
    pinMode(I2S_LR, OUTPUT);
    digitalWrite(I2S_LR, LOW); // Select Left channel
    
    pinMode(SOFT_GND, OUTPUT);
    digitalWrite(SOFT_GND, LOW); // Provide ground

    // Setup LED PWM
    ledcSetup(PWM_CHAN, PWM_FREQ, PWM_RES);
    ledcAttachPin(LED_PIN, PWM_CHAN);
    
    // Onboard LED is inverted: 0 = bright, 255 = off
    ledcWrite(PWM_CHAN, 255); // Start OFF

    setup_i2s();
}

void loop() {
    if (!micReady) {
        delay(100);
        return;
    }
    int32_t samples[64];
    size_t bytes_read = 0;
    
    esp_err_t result = i2s_read(I2S_NUM_0, samples, sizeof(samples), &bytes_read, portMAX_DELAY);
    
    if (result == ESP_OK && bytes_read > 0) {
        const auto levels = audioProcessing::levels(bytes_read / sizeof(samples[0]), [&](size_t i) {
            return audioProcessing::alignedSample(samples[i]);
        });
        const float rms = levels.rms;
        
        // Map RMS to PWM
        // Noise floor is usually around some value, max is around some other.
        // Let's print and adjust if needed, but for now:
        // rms usually ranges from 0 to several thousands with the >> 14 shift.
        // Let's map 0-1000 to 255-0 (inverted)
        
        int brightness = map((int)rms, 0, 1000, 255, 0);
        if (brightness < 0) brightness = 0;
        if (brightness > 255) brightness = 255;
        
        ledcWrite(PWM_CHAN, brightness);

        // Debug output
        static unsigned long last_print = 0;
        if (millis() - last_print > 100) {
            Serial.printf("RMS: %.2f | PWM: %d\n", rms, brightness);
            last_print = millis();
        }
    }
}
