#include "FollowerConfig.h"

// Pulses are clocked from RAM through the CPU pin register. The low gap at the
// end is long enough for the panel to latch before interrupts run again.
void IRAM_ATTR clockMatrixFrame(const uint8_t* data, int nbytes, uint32_t pinMask,
                                uint32_t t0h, uint32_t t1h, uint32_t t0l, uint32_t t1l,
                                uint32_t latchCycles) {
    cpu_ll_write_dedic_gpio_all(0);
    uint32_t warm = cpu_ll_get_cycle_count();
    while ((cpu_ll_get_cycle_count() - warm) < 80) {}

    for (int i = 0; i < nbytes; i++) {
        uint8_t value = data[i];
        for (int bit = 0; bit < 8; bit++) {
            uint32_t high = (value & 0x80) ? t1h : t0h;
            uint32_t low = (value & 0x80) ? t1l : t0l;
            value <<= 1;
            cpu_ll_write_dedic_gpio_all(pinMask);
            uint32_t edge = cpu_ll_get_cycle_count();
            while ((cpu_ll_get_cycle_count() - edge) < high) {}
            cpu_ll_write_dedic_gpio_all(0);
            edge = cpu_ll_get_cycle_count();
            while ((cpu_ll_get_cycle_count() - edge) < low) {}
        }
    }

    cpu_ll_write_dedic_gpio_all(0);
    uint32_t rest = cpu_ll_get_cycle_count();
    while ((cpu_ll_get_cycle_count() - rest) < latchCycles) {}
}
