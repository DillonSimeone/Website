#pragma once

// Returns true for a black frame. The driver handles repeated-black suppression.
static bool packPixels(const CRGB* leds, uint8_t* g_grbBuf, int n, int brightness, bool powerCap, bool lockout) {
    uint32_t scale = lockout ? 0 : (uint32_t)constrain(brightness, 0, 255);

    uint32_t rawSum = 0;
    if (scale > 0) {
        for (int i = 0; i < n; i++) {
            rawSum += (uint32_t)leds[i].r + (uint32_t)leds[i].g + (uint32_t)leds[i].b;
        }
    }

    bool allBlack = (rawSum == 0 || scale == 0);
    if (!allBlack) {
        // Safe power cap for 100 pixels (~450mA USB budget) to prevent 5V rail brownouts
        if (powerCap) {
            constexpr uint32_t kMaxChannelSum = 9000UL;
            uint32_t scaledSum = (rawSum * scale) >> 8;
            if (scaledSum > kMaxChannelSum) {
                scale = (kMaxChannelSum << 8) / rawSum;
            }
        }

        uint32_t outSum = 0;
        for (int i = 0; i < n; i++) {
            uint8_t g = (uint8_t)(((uint32_t)leds[i].g * scale) >> 8);
            uint8_t r = (uint8_t)(((uint32_t)leds[i].r * scale) >> 8);
            uint8_t b = (uint8_t)(((uint32_t)leds[i].b * scale) >> 8);
            g_grbBuf[i * 3 + 0] = g;
            g_grbBuf[i * 3 + 1] = r;
            g_grbBuf[i * 3 + 2] = b;
            outSum += (uint32_t)g + (uint32_t)r + (uint32_t)b;
        }
        allBlack = (outSum == 0);
    }

    if (allBlack) {
        memset(g_grbBuf, 0, n * 3);
    }
    return allBlack;
}
