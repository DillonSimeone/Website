# Haxel CYD controller

Touchscreen BLE controller for Haxel on the ESP32-2432S028R. Build the classic ESP32 target with `pio run -e esp32dev` only when needed. Use a BLE Haxel peer. The Wi-Fi build uses another transport.

The ILI9341 display uses MISO 12, MOSI 13, clock 14, CS 15, DC 2 and backlight 21. XPT2046 touch uses clock 25, MOSI 32, MISO 39, CS 33 and IRQ 36. Check the board revision and calibration if taps miss. Dependencies and display flags live in platformio.ini.

Expect a BLE scan at startup. Verify connect, rescan after disconnect, slider release and staged pin and audio edits during incoming updates. Use serial at 115200 baud for diagnostics. The main loop delegates UI refresh and touch input to Controller. Keep NimBLE changes in HaxelBleClient.

The [refactor comparison](../../Modularization.md#build-evidence) measured 668993 bytes of flash and 36776 bytes of static RAM. This is a historical compilation. Repeat physical display and BLE checks before release.

Reconnect explicitly after a link loss. The controller discards queued offline state and requests fresh state on connect. Run `node _tooling/test-modules.js soak-ble` from ESP32Codes for the host callback sequence. Confirm the scan and reconnect on a real display before promotion.
