#pragma once

static void IRAM_ATTR ws2812_rmt_adapter(const void* src, rmt_item32_t* dest,
                                         size_t src_size, size_t wanted_num,
                                         size_t* translated_size, size_t* item_num) {
    if (src == nullptr || dest == nullptr) {
        *translated_size = 0;
        *item_num = 0;
        return;
    }
    // 80MHz APB / clk_div 2 = 40MHz (25ns per tick)
    // WS2812B: T0H=400ns (16), T0L=850ns (34); T1H=800ns (32), T1L=450ns (18)
    const rmt_item32_t bit0 = {{{ 16, 1, 34, 0 }}};
    const rmt_item32_t bit1 = {{{ 32, 1, 18, 0 }}};
    size_t size = 0;
    size_t num  = 0;
    const uint8_t* psrc = (const uint8_t*)src;
    rmt_item32_t* pdest = dest;
    while (size < src_size && (num + 8) <= wanted_num) {
        uint8_t b = *psrc++;
        for (int i = 0; i < 8; i++) {
            pdest->val = (b & 0x80) ? bit1.val : bit0.val;
            pdest++;
            b <<= 1;
        }
        num += 8;
        size++;
    }
    *translated_size = size;
    *item_num = num;
}
