# 00_SharedCode

Shared local PlatformIO libraries reusable across projects in `PlatformIO/`.

## Using in a project

Add to `platformio.ini`:

```ini
lib_extra_dirs = ../../../00_SharedCode
```

## Libraries

- `WifiPortalLite`: Fast-boot ESP32 Wi-Fi STA connection (`WIFI_PS_NONE`, `WiFi.setAutoReconnect(true)`), fallback 2.4 GHz AP scan diagnostics, non-blocking auto-reconnect with mDNS/OTA refresh, and `resetReasonLabel()`.
