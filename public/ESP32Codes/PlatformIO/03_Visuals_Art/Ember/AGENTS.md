# Ember: Quick Start & Architecture Guide

Welcome to **Ember**, a sound-reactive pattern engine for the ESP32-C3 and ESP32-C6. This document outlines how to build and flash the firmware/filesystem, connect to the device, and navigate the modular firmware architecture.

---

## 1. Modular Firmware Layout (`firmware/src/`)

Ember is split from a single monolithic `main.cpp` into focused modules, plus a reusable local PlatformIO library:

| File | Responsibility |
|---|---|
| `main.cpp` (~250 lines) | Orchestrates includes, `setup()`, `loop()`, `pushSensors()`, and `serviceAutoCycle()`. |
| `AppState.h` | Shared `Settings` struct, constants (`MAX_PIXELS = 1200`), FreeRTOS mutex handles (`g_progMu`, `g_rmtAdcMu`, `g_stateMu`, `g_fsMu`, `g_wsMu`), and `beginOtaDrain()`. |
| `VmEngine.h` | Public VM include. The vm/ directory separates bytecode, lexing, compilation, built-ins and execution. LiveProgram.h owns showcase selection during compilation and the program swap. |
| `AudioEngine.h` | Optional FFT audio task (`C3Analog.h` for ADC1, `C6Mic.h` for I2S), MAD/VU/beat/pitch tracking. |
| `BrownoutGuard.h` | NVS-tracked brownout lockout (`>= 2` consecutive `ESP_RST_BROWNOUT` resets) and non-blocking onboard blue LED alert on GPIO 8 (`pulse -> flick flick flick -> fade -> Morse "BROWN OUT"`). Clean resets clear lockout automatically. |
| `Renderer.h` | C3 uses SPI2 DMA via `C3PixelBus.h`. Keep `EMBER_C3_RMT` for comparisons and preserve C6 RMT mirrors. Check driver startup, brightness, power cap and frame pacing. |
| `SettingsStore.h` | Atomic LittleFS writes (`writeFileAtomic` via fixed `"/ember.tmp"`), `loadSettings()`, `saveSettingsStruct()`, playlist persistence, and pattern CRUD. |
| `WebPortal.h` | Assembles the portal modules and registers handlers in order. Keep the captive handler ahead of local pages and the not-found fallback last. |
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

## Portal and expression changes

Keep the firmware in one translation unit while AppState.h defines device globals. Include WebPortal.h from main.cpp. The portal/ headers have separate owners.

- Network.h manages AP, station reconnect, DNS and mDNS. CaptivePortal.h registers captive probes and static pages. Status.h builds status and sensor JSON and serializes WebSocket writes.
- SocketTransport.h handles connections and fragmented payloads. SocketCommands.h handles pattern changes. SocketSettings.h owns the seven ring descriptors and settings commands. Keep the 4096-byte payload limit.
- ReadRoutes.h and ControlRoutes.h register the HTTP API. LiveControls.h owns live compilation, brightness, pixel count and gate changes across both transports. Release g_stateMu before recording dirty state. Keep the count reduction tail clear and staged reboot count synchronized.
- OtaRoutes.h owns the single-client update state and HTTP 409 response. UpdatePage.h holds the embedded recovery page. Edit the main portal in web_ui/ and regenerate with sync_webui.py.
- Keep bytecode and function IDs stable. Compile outside the render mutex. LiveProgram.h installs only successful programs. Hold g_progMu while borrowing the installed program. Built-ins receive time from the current execution. Jumps are forward-only.
- Run node _tooling/regression.js from ESP32Codes. The host tests exercise showcase compilation, malformed bytecode, swap failure and shared portal mutations with simulated dependencies. Test both esp32c3 and audio plus their filesystem images. See [build and bench notes](../../Modularization.md#flagship-firmware).

## Recorded visual tests

AudioEngine.h owns sampling and synchronized publication. AudioAnalysis.h owns normalization, FFT and smoothing. Renderer.h owns locking, timing and device writes. PixelFrame.h renders a frame with RenderTune.h and PixelOutput.h packs GRB. Keep host replay and the device on these same code paths. Run node _tooling/replay/visual.js from ESP32Codes after analysis, pattern or pixel changes. Inspect mismatches against the preserved recording before accepting a new baseline. See _tooling/replay/README.md for the host color model and bench limits.

## Settings persistence

DeviceSettings.h defines the settings and pin check. SettingsPersistence.h owns JSON and temporary-file replacement. SettingsCommit.h snapshots state, retries failed live settings and schedules reboot after a successful staged save. SettingsStore.h handles editing and pattern storage. Preserve the old seven-field tune input and the ten-field output. Run node _tooling/test-modules.js ember-settings ember-audio-settings from ESP32Codes with both environments' ArduinoJson dependencies installed.

## Boot and storage checks

Boot.h contains the setup sequence exercised by ember-boot and ember-audio-boot. Keep the settings and power-store checks ahead of LED initialization. Failed startup leaves the loop idle. settings.json and ember_pwr have independent storage versions. Run both boot cases with the settings and visual checks. The virtual fixture covers brownout lockout and a stable interval across millis rollover.

## Active pattern recovery

ActivePattern.h publishes name and source together in active.json through writeFileAtomic. Read the legacy pair only when the new record is absent. Keep unsupported records intact and retry ordinary failed writes. Run both Ember boot fixtures and the power-cut campaigns. Verify large custom patterns, fallback and restart on hardware.
