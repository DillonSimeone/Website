# ESP32NOW piezo sender

Maintained unicast sender. The esp32c3 build uses GPIO 4 as analog input. Both project paths point at [the family entry point](../shared/main.cpp) via src_dir. Check the configured peer and radio channel for your receiver. Do not commit new device addresses.

Expect ESPNow Sender at 115200 baud, followed by readings every 100 ms. A change of at least 50 counts sends one int. A queued send does not confirm reception. If initialization or peer setup fails the sender stays idle. Correct the configuration and reboot.

Build esp32c3 in both entries. Run `node _tooling/test-modules.js piezo` from ESP32Codes. See [sampling contract](../shared/MODULE.md) for measured resource use. Verify ADC range and actual reception separately on the intended hardware.
