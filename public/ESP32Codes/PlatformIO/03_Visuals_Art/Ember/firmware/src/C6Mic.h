#pragma once
// Arduino 3.x links the IDF 5 channel driver. Never link legacy I2S on C6.
static i2s_chan_handle_t rx = nullptr;
static void endMic() {
    if (!rx) return;
    i2s_channel_disable(rx);
    i2s_del_channel(rx);
    rx = nullptr;
}

static bool beginMic() {
    i2s_chan_config_t chan = I2S_CHANNEL_DEFAULT_CONFIG(I2S_NUM_0, I2S_ROLE_MASTER);
    chan.dma_frame_num = FFT_N;
    if (i2s_new_channel(&chan, nullptr, &rx) != ESP_OK) return false;
    i2s_std_config_t cfg = {};
    cfg.clk_cfg = I2S_STD_CLK_DEFAULT_CONFIG(SAMPLE_RATE);
    cfg.slot_cfg = I2S_STD_PHILIPS_SLOT_DEFAULT_CONFIG(I2S_DATA_BIT_WIDTH_32BIT, I2S_SLOT_MODE_STEREO);
    cfg.slot_cfg.slot_mask = I2S_STD_SLOT_BOTH;
    cfg.gpio_cfg.mclk = I2S_GPIO_UNUSED;
    cfg.gpio_cfg.bclk = (gpio_num_t)settings.micBCLK;
    cfg.gpio_cfg.ws = (gpio_num_t)settings.micWS;
    cfg.gpio_cfg.dout = I2S_GPIO_UNUSED;
    cfg.gpio_cfg.din = (gpio_num_t)settings.micData;
    if (i2s_channel_init_std_mode(rx, &cfg) == ESP_OK && i2s_channel_enable(rx) == ESP_OK)
        return true;
    i2s_del_channel(rx);
    rx = nullptr;
    return false;
}
