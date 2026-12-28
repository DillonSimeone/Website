# Ember: Quick Start & Architecture Guide

Welcome to **Ember**, a sound-reactive pattern engine for the ESP32-C3 and ESP32-C6. This document outlines how to build and flash the firmware/filesystem, connect to the device, and navigate the modular firmware architecture.

---

## 1. Modular Firmware Layout (`firmware/src/`)

Ember is split from a single monolithic `main.cpp` into focused modules, plus a reusable local PlatformIO library:

| File | Responsibility |
|---|---|
| `main.cpp` (~250 lines) | Orchestrates includes, `setup()`, `loop()`, `pushSensors()`, and `serviceAutoCycle()`. |
| `AppState.h` | Shared `Settings` struct, constants (`MAX_PIXELS = 1200`), FreeRTOS mutex handles (`g_progMu`, `g_rmtAdcMu`, `g_stateMu`, `g_fsMu`, `g_wsMu`), and `beginOtaDrain()`. |
| `VmEngine.h` | Bytecode VM, lexer, compiler, runtime (with bounds checking and `std::isfinite` guards), and atomic live program swap. |
| `AudioEngine.h` | Optional FFT audio task (`C3Analog.h` for ADC1, `C6Mic.h` for I2S), MAD/VU/beat/pitch tracking. |
| `BrownoutGuard.h` | NVS-tracked brownout lockout (`>= 2` consecutive `ESP_RST_BROWNOUT` resets) and non-blocking onboard blue LED alert on GPIO 8 (`pulse -> flick flick flick -> fade -> Morse "BROWN OUT"`). Clean resets clear lockout automatically. |
| `Renderer.h` | Native RMT WS2812B output (`MirrorOutput.h` on C6), `showStrip()` (with toggleable 450 mA `powerCap`), `initFastLED()`, and `renderTask()` (yields every frame so AsyncTCP/Wi-Fi never starve at 1200 px; uses `double clock`). |
| `SettingsStore.h` | Atomic LittleFS writes (`writeFileAtomic` via fixed `"/ember.tmp"`), `loadSettings()`, `saveSettingsStruct()`, playlist persistence, and pattern CRUD. |
| `WebPortal.h` | WebSocket handler, JSON status/sensor builders, OTA `/update` (single-owner `g_otaOwner` + `409` busy guard), captive portal, HTTP API (`/api/discover`, `/api/active`, `/api/sensors`, `/api/gate`, `/api/live`, `/api/set`, `/api/reboot`), and Wi-Fi integration via `00_SharedCode/WifiPortalLite`. |
| `Showcase.h` | Built-in showcase patterns (including `White Light`: `hsv(0, 0, 1);`). |
| `PatternTune.h` | Per-pattern tuning struct with validated `load()` and safe `response()`. |
| `CymaticRipples.h` | Radial wave engine for 8x8 matrix / cube builds. |

### Shared Library
`PlatformIO/00_SharedCode/WifiPortalLite` is linked via `lib_extra_dirs = ../../../00_SharedCode` in `platformio.ini`. It provides:
- `shared_wifi::StaMonitor`: Fast-boot STA connect (`WIFI_PS_NONE`, `WiFi.setAutoReconnect(true)`), fallback 2.4 GHz AP scan diagnostics on Attempt 1 failure, and non-blocking `WiFi.reconnect()` every 15s (survives nightly router reboots).
- `shared_wifi::resetReasonLabel()`: Human-readable `esp_reset_reason()` strings.

### Concurrency Rules
- Never call `markSettingsDirty()` while holding `g_stateMu` (`g_stateMu` is non-recursive).
- Always check the return value of `xSemaphoreTake()` before accessing shared state or calling `xSemaphoreGive()`.
- Guard `wsBroadcastText()`, `wsReplyClient()`, and `ws.cleanupClients(4)` with `g_wsMu` using bounded timeouts.
- Always yield in `renderTask` (`vTaskDelay(2ms)` at `n >= 400`, `1ms` below).

---

## 2. How to Build & Flash

Ember is built using **PlatformIO** (or via the Web Uploader at `_tooling/uploader`).

```sh
# Build and upload firmware (esp32c3 or c6)
pio run -e esp32c3 --target upload

# Build and upload the web UI filesystem (LittleFS)
pio run -e esp32c3 --target uploadfs

# Open the serial monitor
pio device monitor
```

`upload.bat` defaults to the legacy `audio` environment (pass `esp32c3` to override).

---

## 3. How to Connect

* **AP Mode (default fallback):** SSID `Ember-XXXX` (`Ember-Audio-XXXX` on `audio` env), password `ember123`, portal at `http://192.168.4.1/`.
* **Local Control (STA mode, `esp32c3` env):** Enable `localControl` in the Web Uploader's Board Setup (or set `ssid`/`pass` in `/settings.json`). Connects directly with `WIFI_PS_NONE` and auto-reconnects if the AP drops. mDNS advertises `http://ember.local/`.
* **HTTP Control API:** See `firmware/README.md` for `/api/discover`, `/api/active`, `/api/sensors`, `/api/set` (`bright`, `count`, `powerCap`, `resetPower`), and `/api/live` (max 4096 bytes).
