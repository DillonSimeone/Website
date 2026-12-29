# WirelessHaptic leader

The ESP32-C3 captures an INMP441 microphone and broadcasts four haptic channels over ESP-NOW. It also serves a LittleFS settings page. The default force-forward setting preserves the current bench behavior.

## Hardware

| Signal | GPIO |
| --- | ---: |
| Microphone data | 0 |
| I2S clock | 1 |
| Left channel select | 2 |
| Word select | 3 |
| Microphone ground output | 4 |
| Inverted status LED | 8 |
| Performance toggle | 9 |

These are the current firmware assignments. Verify the actual wiring separately.

## Development

Build environment esp32c3 using Espressif 32 6.6.0 and the dependencies in platformio.ini. Build the filesystem with `pio run -e esp32c3 -t buildfs` after changes to data/index.html. The uploader handles deployment. Set ENABLE_WEB_UI to 0 in build_flags to omit the portal.

- main.cpp owns startup, the 64-slot microphone read, broadcast and diagnostics.
- LeaderEngine.h owns the FFT, envelope and 18-byte command generation. It accepts explicit time and has no device I/O.
- LeaderConfig.h and LeaderConfig.cpp define defaults and Preferences persistence.
- SettingsFields.h maps portal fields to typed storage keys and valid ranges.
- LeaderPortal.cpp handles HTTP, DNS and the BOOT button toggle.

The portal validates a complete proposed update before saving any fields. Invalid input returns HTTP 400. Loading stored settings bounds each value to its supported range.

Run `node _tooling/regression.js` from ESP32Codes. See the [replay procedure and resource comparison](../../../../_tooling/replay/README.md). Verify real radio delivery, boot behavior and motor output on hardware before promotion.
