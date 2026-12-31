# SignalForwarder

A BLE peripheral for configuring up to six ESP32-C3 PWM outputs. Build with `pio run -e esp32-c3`. The project uses ArduinoJson and [StorageSchema](../../00_SharedCode/StorageSchema/MODULE.md).

On a fresh board the default output is GPIO 1 at 5000 Hz and 8-bit resolution. Check the saved configuration before connecting loads. Test with a logic analyzer first. Serial at 115200 baud prints the active configuration. Look for the BLE name `SignalForwarderESP32` and the advertising message.

The configuration characteristic takes JSON with a devices array. PWM entries use pin, type, freq and res. Service and control identifiers are defined in src/main.cpp. Preferences use the forwarder namespace and config key. Preserve the stored configuration when troubleshooting a schema refusal. Check PWM frequency, off events and a restart with the same configuration. A BLE connection alone cannot verify output.

See [the storage baseline](../../Modularization.md#virtual-boot-and-versioned-storage). Physical output verification is still required before promotion.
