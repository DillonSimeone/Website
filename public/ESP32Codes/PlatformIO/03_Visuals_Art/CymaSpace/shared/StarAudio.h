#pragma once
#include <Arduino.h>
#include <driver/i2s.h>
#include <arduinoFFT.h>
#include "Peak.h"

namespace starAudio {
class Analyzer {
    double real[sampleCount];
    double imaginary[sampleCount];
    ArduinoFFT<double> fft{real, imaginary, sampleCount, sampleRateHz};
    bool ready = false;

public:
    void begin(int dmaBuffers) {
        i2s_config_t driver = {};
        driver.mode = i2s_mode_t(I2S_MODE_MASTER | I2S_MODE_RX);
        driver.sample_rate = sampleRateHz;
        driver.bits_per_sample = I2S_BITS_PER_SAMPLE_16BIT;
        driver.channel_format = I2S_CHANNEL_FMT_ONLY_RIGHT;
        driver.communication_format = I2S_COMM_FORMAT_STAND_I2S;
        driver.dma_buf_count = dmaBuffers;
        driver.dma_buf_len = sampleCount;
        driver.tx_desc_auto_clear = true;

        i2s_pin_config_t pins = {};
        pins.mck_io_num = I2S_PIN_NO_CHANGE;
#if CONFIG_IDF_TARGET_ESP32C3
        pins.bck_io_num = 3;
        pins.data_in_num = 5;
#else
        pins.bck_io_num = 23;
        pins.data_in_num = 22;
#endif
        pins.ws_io_num = 4;
        pins.data_out_num = I2S_PIN_NO_CHANGE;
        ready = i2s_driver_install(I2S_NUM_0, &driver, 0, nullptr) == ESP_OK &&
                i2s_set_pin(I2S_NUM_0, &pins) == ESP_OK &&
                i2s_start(I2S_NUM_0) == ESP_OK;
        if (!ready) {
            Serial.println("I2S setup failed");
        }
    }

    bool read(Peak& peak) {
        int16_t samples[sampleCount];
        size_t bytes = 0;
        if (!ready || i2s_read(I2S_NUM_0, samples, sizeof(samples), &bytes, portMAX_DELAY) != ESP_OK ||
            bytes != sizeof(samples)) {
            delay(10);
            return false;
        }
        for (int i = 0; i < sampleCount; ++i) {
            real[i] = samples[i];
            imaginary[i] = 0;
        }
        fft.windowing(FFTWindow::Blackman_Nuttall, FFTDirection::Forward);
        fft.compute(FFTDirection::Forward);
        fft.complexToMagnitude();
        peak = findPeak(real);
        return true;
    }
};

inline void printColor(Color color, const char* label = "Hue: ") {
    Serial.print(label);
    Serial.print(color.hue);
    Serial.print(", Brightness: ");
    Serial.println(color.brightness);
}

inline void printPeak(Peak peak, double divisor) {
    Serial.print("Frequency: ");
    Serial.print(static_cast<float>(peak.frequencyHz));
    Serial.print(" Hz, Amplitude: ");
    Serial.println(static_cast<float>(peak.magnitude / divisor));
}
}
