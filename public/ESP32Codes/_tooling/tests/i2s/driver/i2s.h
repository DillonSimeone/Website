#pragma once
#include <cassert>
#include <cstdint>

using i2s_port_t = int;
using esp_err_t = int;
using i2s_channel_fmt_t = int;
using i2s_mode_t = int;
constexpr int I2S_MODE_MASTER = 1, I2S_MODE_RX = 2, ESP_OK = 0;
constexpr int I2S_BITS_PER_SAMPLE_32BIT = 32, I2S_COMM_FORMAT_STAND_I2S = 1;
constexpr int ESP_INTR_FLAG_LEVEL1 = 1, I2S_PIN_NO_CHANGE = -1;
struct i2s_config_t {
    int mode, sample_rate, bits_per_sample, channel_format;
    int communication_format, intr_alloc_flags, dma_buf_count, dma_buf_len;
};
struct i2s_pin_config_t {
    int bck_io_num, ws_io_num, data_out_num, data_in_num;
};
static int installError = 0, pinError = 0, pinCalls = 0, releases = 0;
static bool installed = false;

int i2s_driver_install(int port, const i2s_config_t* config, int, void*) {
    assert(port == 1 && !installed);
    assert(config->sample_rate == 16000 && config->bits_per_sample == 32);
    installed = !installError;
    return installError;
}
int i2s_set_pin(int port, const i2s_pin_config_t* pins) {
    assert(port == 1 && installed);
    assert(pins->bck_io_num == 6 && pins->ws_io_num == 7 && pins->data_in_num == 2);
    assert(pins->data_out_num == I2S_PIN_NO_CHANGE);
    ++pinCalls;
    return pinError;
}
int i2s_driver_uninstall(int port) {
    assert(port == 1 && installed);
    installed = false;
    ++releases;
    return ESP_OK;
}
