#pragma once
#include <Arduino.h>
#include <driver/i2s.h>
#include "BraceLevel.h"

namespace brace {
constexpr int motor1 = 5;
constexpr int motor2 = 21;
constexpr int ledPin = 7;
#if CONFIG_IDF_TARGET_ESP32C3
constexpr int dataPin = 3;
constexpr int selectPin = 10;
#else
constexpr int dataPin = 16;
constexpr int selectPin = 17;
#endif

inline void drive(int left, int right) {
    analogWrite(motor1, left);
    analogWrite(motor2, right);
}

inline bool begin() {
    pinMode(motor1, OUTPUT);
    pinMode(motor2, OUTPUT);
    digitalWrite(motor1, LOW);
    digitalWrite(motor2, LOW);
    pinMode(selectPin, OUTPUT);
    digitalWrite(selectPin, LOW);

    i2s_config_t driver = {};
    driver.mode = i2s_mode_t(I2S_MODE_MASTER | I2S_MODE_RX);
    driver.sample_rate = 44100;
    driver.bits_per_sample = I2S_BITS_PER_SAMPLE_16BIT;
    driver.channel_format = I2S_CHANNEL_FMT_ONLY_LEFT;
    driver.communication_format = I2S_COMM_FORMAT_STAND_I2S;
    driver.dma_buf_count = 8;
    driver.dma_buf_len = 64;
    i2s_pin_config_t pins = {};
    pins.mck_io_num = I2S_PIN_NO_CHANGE;
    pins.bck_io_num = 6;
    pins.ws_io_num = 4;
    pins.data_out_num = I2S_PIN_NO_CHANGE;
    pins.data_in_num = dataPin;
    return i2s_driver_install(I2S_NUM_0, &driver, 0, nullptr) == ESP_OK &&
           i2s_set_pin(I2S_NUM_0, &pins) == ESP_OK;
}

inline int16_t sample() {
    int16_t block[64];
    size_t bytes = 0;
    if (i2s_read(I2S_NUM_0, block, sizeof(block), &bytes, pdMS_TO_TICKS(20)) != ESP_OK ||
        bytes != sizeof(block)) {
        return 0;
    }
    // Both prototypes drive the motors from the first sample of each block.
    return block[0];
}
}
