#ifdef V5_BOOT_TRACE
#include <esp_rom_sys.h>

// Trace the transition from the bootloader to IDF startup on the V5 bench.
extern "C" void __real_esp_clk_init();
extern "C" void __wrap_esp_clk_init() {
    esp_rom_printf("V5 clock init start\n");
    __real_esp_clk_init();
    esp_rom_printf("V5 clock init complete\n");
}
#endif
