# OLED sanity test

Raspberry Pi Pico diagnostic for a 128 × 64 SSD1306 display. This is a non-C3 project. Build with `pio run -e pico` only for a Pico test. PlatformIO supplies Adafruit SSD1306 and GFX.

Connect power and common ground for the display module, then SDA and SCL on one of GP0/1, GP4/5 or GP2/3. The sketch tries both orientations at addresses 0x3C and 0x3D. Use the 115200 baud startup log to identify the winning pair. Look for a changing frame count and moving box. If detection fails, inspect power, the bus pair, module address and pull-ups.

There are no persisted settings. Keep the Pico pin mapping and I2C implementation in this project. This entry documents the source. No current physical display check or Pico resource baseline was recorded during the audit.
