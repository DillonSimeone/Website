#pragma once
#include <Arduino.h>
#include <driver/i2s.h>
#include <arduinoFFT.h>

namespace spectrum16 {
constexpr int sampleRate = 16000;
constexpr int bufferSize = 1024;

// ===== AUDIO STATE =====
float vReal[bufferSize];
float vImag[bufferSize];
ArduinoFFT<float> FFT(vReal, vImag, bufferSize, sampleRate);

uint16_t audioMagnitude = 0;
float audioFrequency = 0;

static bool ready = false;

void setupI2SMic() {
    pinMode(MIC_SEL, OUTPUT);
    digitalWrite(MIC_SEL, LOW);

    i2s_config_t i2s_config = {
        .mode = (i2s_mode_t)(I2S_MODE_MASTER | I2S_MODE_RX),
        .sample_rate = sampleRate,
        .bits_per_sample = I2S_BITS_PER_SAMPLE_16BIT,
        .channel_format = I2S_CHANNEL_FMT_ONLY_LEFT,
        .communication_format = I2S_COMM_FORMAT_I2S,
        .intr_alloc_flags = ESP_INTR_FLAG_LEVEL1,
        .dma_buf_count = 4,
        .dma_buf_len = bufferSize,
        .use_apll = false,
        .tx_desc_auto_clear = false,
        .fixed_mclk = 0
    };

    i2s_pin_config_t pin_config = {
        .bck_io_num = I2S_SCK,
        .ws_io_num = I2S_WS,
        .data_out_num = I2S_PIN_NO_CHANGE,
        .data_in_num = I2S_SD
    };

    if (i2s_driver_install(I2S_PORT, &i2s_config, 0, nullptr) == ESP_OK) {
        ready = i2s_set_pin(I2S_PORT, &pin_config) == ESP_OK && i2s_zero_dma_buffer(I2S_PORT) == ESP_OK;
        if (!ready) {
            i2s_driver_uninstall(I2S_PORT);
        }
    }
    if (!ready) {
        Serial.println("I2S startup failed");
    }
}

void analyzeFreq(bool traceMagnitude) {
    if (!ready) {
        delay(10);
        return;
    }
    int16_t samples[bufferSize];
    size_t bytesRead = 0;
    if (i2s_read(I2S_PORT, samples, sizeof(samples), &bytesRead, portMAX_DELAY) != ESP_OK ||
        bytesRead < sizeof(samples)) {
        audioMagnitude = 0;
        return;
    }

    long sum = 0;
    for (int i = 0; i < bufferSize; i++) {
        vReal[i] = (float)samples[i];
        vImag[i] = 0.0;
        sum += abs(samples[i]);
    }
    audioMagnitude = sum / bufferSize;
    if (traceMagnitude) {
        Serial.println(audioMagnitude);
    }

    FFT.windowing(vReal, bufferSize, FFT_WIN_TYP_HAMMING, FFT_FORWARD);
    FFT.compute(vReal, vImag, bufferSize, FFT_FORWARD);
    FFT.complexToMagnitude(vReal, vImag, bufferSize);

    int maxIndex = 1;
    float maxValue = vReal[1];
    for (int i = 2; i < bufferSize/2; i++) {
        if (vReal[i] > maxValue) {
            maxValue = vReal[i];
            maxIndex = i;
        }
    }
    audioFrequency = maxIndex * ((float)sampleRate / bufferSize);
}

} // namespace spectrum16
