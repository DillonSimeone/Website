# Ember

Write patterns in the board's Wi-Fi portal and preview them on addressable LEDs. Ember compiles expressions to bytecode and renders them in a separate FreeRTOS task. Audio analysis is optional.

## Choose hardware

**FLASH** identifies the chip and chooses the matching build automatically. Probing resets the board. Both **esp32c3** and **c6** accept audio settings from Board Setup. The older **audio** environment remains available from the CLI.

## Configure the installation

**Edit pins & startup** shows GPIO assignments, LED count (`1-1200`), brightness, and microphone controls. Choose a startup pattern (including **White Light** for solid workspace illumination) or add more to loop a playlist. FLASH replaces the firmware and LittleFS, including any patterns stored only on the board.

- **Power cap (450 mA):** Toggleable via `powerCap` (default `true`). When enabled, `showStrip()` limits total channel sum to `kMaxChannelSum = 9000UL` (~450 mA on USB 5V). Turn it off when using a dedicated, power-injected 5V supply.
- **Local control:** Toggleable via `localControl` in Board Setup with `ssid` and `pass`. On boot, Ember tries `WiFi.begin()` directly (fast boot); if Attempt 1 fails, it runs `WiFi.scanNetworks()` and prints detected 2.4 GHz APs (SSID, RSSI, channel) to serial. After 3 failed attempts, it falls back to AP mode (`Ember-XXXX`).

## Brownout auto-throttle (Power Guard)

Ember tracks a learned safe brightness ceiling in NVS (`Preferences` namespace `ember_pwr`):

1. **Boot dark:** LEDs are held at `0` through `initBrownoutGuard()`, `initFastLED()`, and Wi-Fi connection so there is no startup current spike.
2. **Pre-armed test:** Before lighting up, `startBrownoutRamp()` saves `testing = true` and `lastTry = min(brightness, maxBright)` to NVS.
3. **Soft ramp and hold:** Brightness ramps from `0` to `lastTry` over `1s`, then holds for `5s`. If it survives without resetting, `testing` is cleared in NVS.
4. **Automatic step-down:** On `ESP_RST_BROWNOUT` (or `ESP_RST_POWERON` while `testing` is `true`), `maxBright` steps down by `13/255` (~5%, floor `13/255`).
5. **Re-testing a higher limit:** Once `maxBright` is lowered, raising `brightness` to `100%` stays clamped to `maxBright`. Call `/api/set?resetPower=1` (or click **Reset cap** in Universal Light Controls) to reset `maxBright` to `255` (`100%`). If a brownout occurs after resetting, Ember steps down again `255 -> 242 -> 229 ...` until it finds a new stable ceiling.

## HTTP API

All responses include `Access-Control-Allow-Origin: *`.

- `GET /api/discover`: Returns `device`, `hostname`, `ip`, `apMode`, `localControl`, `powerCap`, `bright`, `maxBright`, `maxBrightPct`, `brownouts`, `resetReason`, `pwrTesting`, `count`, and `name`.
- `GET /api/active`: Returns `name`, `code`, `error`, `bright`, and `count`.
- `GET /api/sensors`: Returns live FPS, audio, pin, brightness, count, and pattern tuning state.
- `GET|POST /api/set`: Accepts `bright` (`0-255`), `count` (`1-1200`), `powerCap` (`0|1`), and `resetPower` (`0|1`). Changes are debounced and persisted to `/settings.json` after `250ms`.
- `POST /api/live`: Compiles and runs a pattern from form fields `name` and `code`.

## Serial diagnostics

Periodic telemetry prints `ledFPS`, `activeFPS`, `pixels`, `bright`, `cap`, `cpu`, `heap`, `minHeap`, `uptime`, and `stat`. Network updates log with `[net]` and brownout guard events log with `[pwr]`.

## Connect

Join `Ember-XXXX` or `Ember-Audio-XXXX` with password `ember123` (or open the STA IP / `http://ember.local` when `localControl` is enabled). The portal lets you change patterns, edit code, and adjust the installation over Wi-Fi.

## Manual builds

From this folder use `pio run -e esp32c3 -t upload`, then `pio run -e esp32c3 -t uploadfs`. Substitute the selected environment in both commands. The legacy `upload.bat` defaults to the C3 audio build.
