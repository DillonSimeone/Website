# 00_SharedCode

Shared local PlatformIO libraries reusable across projects in `PlatformIO/`.

[StartupHealth](StartupHealth/MODULE.md) gates C3 OTA confirmation and crash-loop repair on product progress. Its FieldTrace header also lets other applications compile out serial diagnostics independently.

## Using in a project

Add to `platformio.ini`:

```ini
lib_extra_dirs = ../../../00_SharedCode
```

## Libraries

- `WifiPortalLite`: Fast-boot ESP32 Wi-Fi STA connection (`WIFI_PS_NONE`, `WiFi.setAutoReconnect(true)`), fallback 2.4 GHz AP scan diagnostics, non-blocking auto-reconnect with mDNS/OTA refresh, and `resetReasonLabel()`.

- [I2sAudioInput](I2sAudioInput/MODULE.md) configures standard I2S master reception with 32-bit slots. Applications supply pins, sample rate, channel and DMA dimensions.
- [EspNowPeer](EspNowPeer/MODULE.md) registers an unencrypted station peer for ESP-NOW. Applications own radio initialization, addressing and message formats.
- [AudioProcessing](AudioProcessing/MODULE.md) measures levels, smooths envelopes and prepares FFT input.
- [EspNowReceive](EspNowReceive/MODULE.md) adapts the IDF callback and can publish validated state snapshots.
- [BleNotifications](BleNotifications/MODULE.md) shares ATT payload and notification helpers without linking a Bluetooth stack.

Use `node _tooling/audit.js` from ESP32Codes and inspect `consumers` to find affected environments. Header-only libraries can use an explicit include path in build_flags, for example `-I../../../00_SharedCode/AudioProcessing/src`. Adjust the number of parent directories for the project. Libraries with source files also need PlatformIO library discovery.

- [StorageSchema](StorageSchema/MODULE.md) checks persistent JSON and Preferences versions before settings are applied or rewritten.

- [C3BootReport](C3BootReport/MODULE.md) publishes bounded startup identity and progress for the SuperMini C3 acceptance runner.

- [PortalSession](PortalSession/MODULE.md) handles bounded station startup, captive DNS, synchronous request servicing and strict numeric fields.
- [Spectrum16](Spectrum16/MODULE.md) is the left-channel 16-bit FFT and pixel adapter for ESP32I2SMic and CogworksMiniESP32C3.
- [OtaUploadForm](OtaUploadForm/MODULE.md) supplies the embedded browser upload script for Ember and DeafDoorbell.
- [SettingsPublish](SettingsPublish/MODULE.md) handles complete writes and replacement of settings files separately from StorageSchema.

Use [the overlap review](../Overlap.md) to evaluate new sharing candidates. Use unique public header names. Ember already has a local SettingsCommit.h.

[Rejuvenation](Rejuvenation/MODULE.md) coordinates quiet-window restarts and a one-use RTC handoff with C3BootReport. It is used by Ember, Haxel and DeafDoorbell.
