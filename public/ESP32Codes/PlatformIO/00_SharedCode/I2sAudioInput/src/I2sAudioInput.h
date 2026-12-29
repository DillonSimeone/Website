#pragma once

#include <driver/i2s.h>

namespace i2sAudioInput {

struct Config {
    i2s_port_t port;
    int clockPin;
    int wordSelectPin;
    int dataPin;
    uint32_t sampleRateHz;
    int dmaBuffers;
    int samplesPerBuffer;
    i2s_channel_fmt_t channel;
};

// Standard I2S, RX master, aligned 32-bit slots. The caller owns read timing.
inline esp_err_t begin(const Config& config) {
    i2s_config_t driver = {};
    driver.mode = static_cast<i2s_mode_t>(I2S_MODE_MASTER | I2S_MODE_RX);
    driver.sample_rate = config.sampleRateHz;
    driver.bits_per_sample = I2S_BITS_PER_SAMPLE_32BIT;
    driver.channel_format = config.channel;
    driver.communication_format = I2S_COMM_FORMAT_STAND_I2S;
    driver.intr_alloc_flags = ESP_INTR_FLAG_LEVEL1;
    driver.dma_buf_count = config.dmaBuffers;
    driver.dma_buf_len = config.samplesPerBuffer;

    i2s_pin_config_t pins = {};
    pins.bck_io_num = config.clockPin;
    pins.ws_io_num = config.wordSelectPin;
    pins.data_out_num = I2S_PIN_NO_CHANGE;
    pins.data_in_num = config.dataPin;

    esp_err_t result = i2s_driver_install(config.port, &driver, 0, nullptr);
    if (result != ESP_OK) {
        return result;
    }
    result = i2s_set_pin(config.port, &pins);
    if (result != ESP_OK) {
        i2s_driver_uninstall(config.port);
    }
    return result;
}

} // namespace i2sAudioInput
