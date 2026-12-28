# Ember

Write patterns in the board's Wi-Fi portal and preview them on addressable LEDs. Ember compiles expressions to bytecode and renders them in a separate FreeRTOS task. Audio analysis is optional.

## Choose hardware

**FLASH** identifies the chip and chooses the matching build automatically. Probing resets the board. Both **esp32c3** and **c6** accept audio settings from Board Setup. The older **audio** environment remains available from the CLI.

## Configure the installation

**Edit pins & startup** shows GPIO assignments, LED count (`1-1200`), brightness, and microphone controls. Choose a startup pattern (including **White Light** for solid workspace illumination) or add more to loop a playlist. FLASH replaces the firmware and LittleFS, including any patterns stored only on the board.

- **Power cap (450 mA):** Toggleable via `powerCap` (default `true`). When enabled, `showStrip()` limits total channel sum to `kMaxChannelSum = 9000UL` (~450 mA on USB 5V). Turn it off when using a dedicated, power-injected 5V supply.
- **Local control:** Toggleable via `localControl` in Board Setup with `ssid` and `pass`. On boot, Ember disables Wi-Fi modem sleep (`WIFI_PS_NONE`), enables `WiFi.setAutoReconnect(true)`, and tries `WiFi.begin()` directly (fast boot); if Attempt 1 fails, it runs `WiFi.scanNetworks()` and prints detected 2.4 GHz APs (SSID, RSSI, channel) to serial. After 3 failed attempts, it falls back to AP mode (`Ember-XXXX`). Once connected in STA mode, `serviceWiFiReconnect()` retries every `15s` if the link drops (e.g., nightly router reboots) and re-announces mDNS/OTA on reconnect.

## Brownout lockout and onboard status LED

Ember tracks repeated brownouts in NVS (`Preferences` namespace `ember_pwr`):

1. **Detection:** Each boot with `esp_reset_reason() == ESP_RST_BROWNOUT` increments `brownouts` in NVS.
2. **Temporary lockout:** After 2 consecutive brownouts, the LED strip is held off (`scale = 0`) for that session while Wi-Fi and HTTP APIs stay alive.
3. **Onboard blue LED (GPIO 8, active LOW):** During lockout, the onboard blue LED loops: smooth pulse, three quick flicks (`flick flick flick`), slow fade, and Morse code for `BROWN OUT` (`-... .-. --- .-- -.   --- ..- -`). Skipped automatically if GPIO 8 is assigned to LEDs or a mic.
4. **Recovery / reset:** Unplugging and replugging (any non-brownout reset) clears lockout automatically so normal operation resumes immediately. You can also clear it over Wi-Fi via `/api/set?resetPower=1` (or **Clear alert** in Universal Light Controls).

## HTTP API

All responses include `Access-Control-Allow-Origin: *`.

- `GET /api/discover`: Returns `device`, `hostname`, `ip`, `apMode`, `localControl`, `powerCap`, `bright`, `brownoutLockout`, `maxBright`, `maxBrightPct`, `brownouts`, `resetReason`, `count`, and `name`.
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
