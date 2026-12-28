#pragma once
// C6 Arduino 3.x. Fan out one RMT signal through the GPIO matrix.
// All JSTs see identical bits, without reserving a channel per connector.
static rmt_data_t symbols[MAX_PIXELS * 24];

static bool beginPixels() {
    int pin = settings.pixelPin;
    if (!rmtInit(pin, RMT_TX_MODE, RMT_MEM_NUM_BLOCKS_2, 10000000)) return false;
    uint32_t signal = REG_GET_FIELD(GPIO_FUNC0_OUT_SEL_CFG_REG + 4 * pin, GPIO_FUNC0_OUT_SEL);
    for (int mirror : {settings.mirrorA, settings.mirrorB}) {
        if (mirror < 0) continue;
        pinMode(mirror, OUTPUT);
        esp_rom_gpio_connect_out_signal(mirror, signal, false, false);
    }
    return true;
}

static void writePixels(const uint8_t* bytes, int length) {
    if (!bytes || length <= 0 || length > MAX_PIXELS * 3) return;
    int i = 0;
    for (int j = 0; j < length; ++j) {
        for (int mask = 128; mask; mask >>= 1) {
            auto& bit = symbols[i++];
            bit.level0 = 1;
            bit.duration0 = (bytes[j] & mask) ? 8 : 4;
            bit.level1 = 0;
            bit.duration1 = 13 - bit.duration0;
        }
    }
    rmtWrite(settings.pixelPin, symbols, i, RMT_WAIT_FOR_EVER);
}
