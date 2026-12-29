# 00_SharedCode

Shared local PlatformIO libraries reusable across projects in `PlatformIO/`.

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
