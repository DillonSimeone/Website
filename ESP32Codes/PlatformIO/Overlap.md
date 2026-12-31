# Cross-project overlap review

Run `node _tooling/overlap.js` from ESP32Codes. The match count uses [the guide's measurement](../_tooling/footprint.js) and includes generated-looking code unless explicitly excluded there. A normalized line number skips blanks and full-line // comments. Each later line counts once, attributed to the first matching earlier file. The candidates section uses API-name searches. It can miss wrappers or flag unrelated applications. Inspect actual state, hardware and lifecycle before extracting a library.

The previous pass had 761 matching lines. This pass leaves 84. PlatformIO source moved from 1505847 to 1480247 bytes including the shared implementations. The separate guide comparison starts earlier at 0974ff9d.

## What now has one owner

- [PortalSession](00_SharedCode/PortalSession/MODULE.md) bounds Wi-Fi attempts for WebFastLed and PWM. The two preserve different polling intervals and AP policies. PWM and Cogworks also share captive DNS, service order and decimal validation. Invalid fields now return 400. [PWM](04_Communications/shared/MODULE.md) keeps the legacy analogWrite and LEDC backends distinct. Use the private export when opening the legacy project in Arduino IDE.
- Ember's WifiPortalLite has retry, reconnect and mDNS behavior. Haxel's asynchronous captive handling, WirelessHaptic's radio switching and DeafDoorbell's audio servicing have different scheduling requirements. Do not route them through the blocking station helper. Ember and DeafDoorbell share [the OTA progress script](00_SharedCode/OtaUploadForm/MODULE.md). The doorbell manual now links directly to the shared protocol. Old web-only download URLs must change.
- Haxel StateFields.h writes the same bin metadata and GPIO conflict records to HTTP and BLE. HTTP retains unavailable, BLE retains unavail. Compact BLE state remains separate from its detailed bins message. BleNotifications continues to handle payload overhead and publication. Haxel command pacing and the NimBLE microphone's packet queue have different flow control. Classic Bluetooth uses different APIs. No shared connection singleton is appropriate.
- [SettingsPublish](00_SharedCode/SettingsPublish/MODULE.md) owns checked replacement in five writers across three products. StorageSchema still governs compatibility. Keep device-specific migration, locks, file names, dirty flags, NVS and fallback defaults with each app. Do not mistake a simulated write for hardware durability.
- [Spectrum16](00_SharedCode/Spectrum16/MODULE.md) owns the two diagnostic FFT paths. Only Cogworks activates thresholds and the portal. Three older 32-bit inputs now use I2sAudioInput and checked block reads. Haxel shares parameter setters across 13 patterns. [DataGlove](05_Robotics_Vehicles/DataGlove/shared/MODULE.md) shares debounce, timing and wire data. Invalid packets no longer reach motor control. GPIO writes run in the receiver loop. The Arduino and PlatformIO blink targets share the same sketch.

## Remaining ten-line matches

| Lines | Locations | Decision |
| ---: | --- | --- |
| 16 | oledTestStripTest and ESP32C6 | Includes and board constants. Check actual display, bus and pin profiles before sharing. |
| 15 | ESP32S3 and FreeNoveESP32WroverDev | Camera pin assignments. Validate camera driver and both non-C3 profiles together. |
| 12 | CH32V003 haptic pair | Register-level ADC setup belongs to the CH32 family. Requires its own toolchain and hardware checks. |
| 11 | hapticsSoundReactive and DeafClock | Guard and threshold loop around the common block reader. Outputs and timing policy belong to each product. |
| 10 | Spectrum16 and ESP32HapticControl_INMP441 | I2S initializer tail. Review format, channel, buffer and clock behavior before sharing more. |
| 10 | AudioLux audioshield.cpp and fft.cpp | Indexed getters in independent backends. |
| 10 | AudioLux pixelmap.h and pixl.h | Include lists with different entry points. |

## C3 measurements

Flash and static RAM in bytes. Each row compares against the immediate pre-pass build. All listed builds met their budgets. ESP32I2SMic removed unused Wi-Fi, WebServer and DNSServer dependencies. Its direct sizes are shown after the comparison guard correctly rejected the different dependency set. No portal filesystem files changed. These are compiler results only. Several historical pin assignments are unsuitable for a SuperMini. In particular, MainGlove and Sender retain classic ESP32 outputs 22 and 23.

| Project / environment | Flash before | Flash after | RAM before | RAM after |
| --- | ---: | ---: | ---: | ---: |
| ESP32I2SMic / esp32c3 | 415568 | 284008 | 29104 | 22412 |
| CogworksMiniESP32C3 / esp32c3 | 803508 | 803930 | 48084 | 48092 |
| DataGlove MainGlove / esp32c3 | 244872 | 244572 | 13964 | 13996 |
| DataGlove Sender / esp32c3 | 704758 | 704674 | 37676 | 37636 |
| DataGlove Receiver / esp32c3 | 699810 | 699912 | 37564 | 37580 |
| ESP32WebsiteControlledPWM / esp32c3 | 789382 | 789264 | 41284 | 41284 |
| Haxel / c3BLU | 1197634 | 1196888 | 51732 | 51732 |
| Haxel / c3WIFI | 1604216 | 1603586 | 71316 | 71316 |
| Ember / esp32c3 | 1016206 | 1016156 | 59212 | 59212 |
| Ember / audio | 1013956 | 1013906 | 59212 | 59212 |
| WebFastLed / esp32c3 | 886236 | 886266 | 41524 | 41524 |
| DeafDoorbell Leader / esp32c3 | 959464 | 959456 | 59628 | 59628 |
| DeafDoorbell Follower / esp32c3 | 735160 | 735160 | 38500 | 38500 |
| DeafDoorbell Leader / leader-legacy | 960156 | 960148 | 59644 | 59644 |
| DeafDoorbell Leader / esp32c3-ota | 959464 | 959456 | 59628 | 59628 |
| DeafDoorbell Follower / esp32c3-repeater | 733244 | 733244 | 38492 | 38492 |
| hapticsSoundReactive / esp32c3 | 270252 | 270422 | 16076 | 16004 |
| DeafClock / esp32c3 | 258704 | 258852 | 16036 | 15956 |
| Mircocontroller2PCB2025Winter / esp32c3 | 289342 | 289420 | 16728 | 16656 |
| Blink_Test / esp32c3 | 244068 | 244068 | 13900 | 13900 |

The two pre-existing I2sAudioInput callers were rebuilt as well. The exported legacy analogWrite sketch compiled in an isolated C3 PlatformIO project. No board was flashed. Recheck real sensor, radio, actuator, power-loss and OTA behavior before release.

LittleFS builds completed for Haxel c3WIFI (524288 bytes), Ember esp32c3 and audio (131072 each) and WebFastLed esp32c3 (1441792). These are image sizes. They do not measure payload use. The final ESP32I2SMic diagnostic saves 131560 flash bytes and 6692 static RAM bytes versus its reference. Its driver startup now reports setup failure before allowing reads.
