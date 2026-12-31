# WebFastLed

Maintained C3 firmware for editing strip patterns through a browser. The esp32c3 environment uses WS2812B data on GPIO 2 in GRB order. Check the strip count and power arrangement before connecting the output. LittleFS stores settings and patterns.

At boot the firmware mounts LittleFS, loads settings, installs a default animated HSV pattern and starts the portal. Watch 115200 baud for the station or fallback AP address and Server started. Inspect Storage.cpp if settings writes are disabled. Preserve data before testing mount failure because the mount enables format on failure.

Run `node _tooling/regression.js --affected PlatformIO/03_Visuals_Art/WebFastLed` from ESP32Codes and check the settings power-cut campaign with `node _tooling/faults.js`. Build esp32c3 and any changed filesystem separately. Check pattern save, reboot and actual strip order on hardware. See [resource policy](../../Apotheosis.md).

The renderer refreshes its code snapshot under the storage mutex between frames. Changed source clears the interpreter variable table. Identical source preserves it. Run `node _tooling/test-modules.js webfastled webfastled-settings soak-wifi` for repeated live edits, state isolation and station join behavior.
