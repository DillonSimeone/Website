# Ember

Write patterns in the board's Wi-Fi portal and preview them on addressable LEDs. Ember compiles expressions to bytecode and renders them in a separate FreeRTOS task. Audio analysis is optional.

## Choose hardware

**FLASH** identifies the chip and chooses the matching build automatically. Probing resets the board. Both **esp32c3** and **c6** accept audio settings from Board Setup. The older **audio** environment remains available from the CLI.

## Configure the installation

**Edit pins & startup** shows GPIO assignments, LED count (`1-1200`), brightness, and microphone controls. Choose a startup pattern (including **White Light** for solid workspace illumination) or add more to loop a playlist. FLASH replaces the firmware and LittleFS, including any patterns stored only on the board.

- **Power cap** defaults to on. PixelOutput.h limits the sum of packed RGB channels to 9,000 per line. The resulting current depends on the LED revision. This software limit cannot measure USB draw or account for idle pixels, mirrored lines or the board.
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

## Five-panel Bass Sun diagnostics

On C3 the SPI2 DMA driver sends a complete WS2812 frame over the configured data pin alone. Leave SPI2 free. At 2.5 MHz each bit becomes 100 or 110 with 96 zero bytes at each end. A 320-pixel transfer occupies 3,072 bytes. The driver reserves 10,992 DMA-capable bytes once for up to 1,200 pixels plus driver overhead. Initialization or the initial blank transfer failing reports a startup fault. Use -DEMBER_C3_RMT only for a comparison build. C6 mirrors retain RMT.

For a diagnostic build, use five chained panels (320 pixels), GPIO 5 data and the MAX4466 on GPIO 3 with GPIO 4 soft ground for this fixture. Confirm LED SPI2 DMA ready. With Wi-Fi enabled and brightness 10, make noise and inspect complete Sun GRB reporting intervals after opening the monitor. Expect nonzero frames, greenMax at most 9, panelMismatch=0 and txErrors=0. The first interval can include earlier settings. Compare with Wi-Fi disabled under the same conditions. The counters describe submitted data and driver errors. They cannot see a corrupted signal at a panel. If flashes persist, check data timing and supply and ground at the panels during radio activity.

## Runtime health on SuperMini C3

A user reported clean LED output with Wi-Fi and repeated button-free USB uploads after the SPI2 and uploader changes. This observation predates the runtime monitor. Keep separate acceptance evidence for each promoted build.

Both C3 variants arm planned rejuvenation after 24 hours or under the shared heap-pressure policy. They still need three minutes of observed quiet. Clients, activity, OTA, pending saves and unsupported large custom snapshots can postpone it. See [Rejuvenation](../../../00_SharedCode/Rejuvenation/MODULE.md) for the exact state restored. Silence itself never indicates a stall.

A separate 1 Hz ESP timer watches rendered frames relayed by the main loop. During OTA it checks upload progress directly, including blocking ArduinoOTA transfers. After 60 seconds without progress it raises an SDK panic for fault classification and recovery. A stopped scheduler still requires the platform watchdog. A broken Wi-Fi connection alone does not trip this timer. The host fixture tests progress, timeout edges and clock wrap. An [instrumented SuperMini C3](../../../Recovery.md#ember-runtime-recovery) recovered from independent loop and renderer stalls and restored live state after accelerated daily maintenance. Full wall-clock endurance remains separate.

On the pinned C3 platform Ember also registers the idle task with the hardware task watchdog and enables panic after eight seconds of starvation. This changes the task watchdog timeout for the entire application. New workloads must allow the idle task to run, including during long flash operations. The interrupt watchdog separately handles a blocked tick. See the [physical scheduler tests](../../../Recovery.md#scheduler-and-update-interruptions) and [Espressif watchdog reference](https://docs.espressif.com/projects/esp-idf/en/v4.4.6/esp32c3/api-reference/system/wdts.html).

| C3 build | Linked flash | Static RAM | Image | Free in slot |
| --- | ---: | ---: | ---: | ---: |
| esp32c3 | 1033688 | 59556 | 1090528 | 875552 |
| audio | 1031444 | 59556 | 1087680 | 878400 |
| esp32c3 field | 1024930 | 59396 | 1080560 | 885520 |
| audio field | 1023658 | 59388 | 1078976 | 887104 |

All values are bytes. The timer uses additional runtime memory. Before the scheduler and upload changes, the diagnostic images were 1,090,272 and 1,087,424 bytes respectively.

### Interrupted portal updates

On C3 the upload request gets a 20-second TCP receive timeout. The rest of the web server keeps its original timeout. If the client closes early, the receiver aborts the incomplete write, releases the request and resumes rendering. The application still checks for 30 seconds without OTA activity. Retry from byte zero. The [bench record](../../../Recovery.md#scheduler-and-update-interruptions) distinguishes incomplete writes from a fully installed image that fails its first boot.
