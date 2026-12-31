# Haxel — Agent / Maintainer Guide

Haxel turns an ESP32 + motor driver into a programmable haptic engine with a web UI (WiFi captive portal) or Chrome Web Bluetooth (BLE builds).

**Paths (current tree):**
- Firmware: `PlatformIO/02_Audio_Haptics/Haxel/firmware/`
- Hosted portals: `public/Projects/Haxel/` (`index.html` WiFi docs, `bluetooth.html` BLE)
- Flasher: `public/ESP32Codes/_tooling/uploader/`

For product vision and older phased specs see sibling `*_SPEC.md` / `ROADMAP.md`. Prefer this file + `firmware/` when behavior disagrees with outdated specs.

---

## Flash

### Web Uploader (preferred)

1. `firmware/upload.bat` → opens `_tooling/uploader/start-uploader.bat`
2. Browser **http://localhost:3567**
3. Project **Haxel/firmware**, pick ENV + COM port → **BUILD & FLASH DEVICE**  
   (runs `upload` then `uploadfs` when LittleFS is configured)

Details: [`_tooling/uploader/README.md`](../../../_tooling/uploader/README.md)

### Manual PlatformIO

```bat
cd firmware
pio run -e c3WIFI -t upload
pio run -e c3WIFI -t uploadfs
pio device monitor
```

ESP32-C3 download mode if needed: hold BOOT → pulse RESET → release BOOT.

---

## Modular builds (`platformio.ini`)

Naming: `<board><TRANSPORT>`. Default env: **`c3WIFI`**.
All hardware features (FastLED, Audio FFT, Knobs, OLED, and WiFi ESP-NOW Mesh) are compiled in and toggled at runtime in Device settings.

| Env | Transport | Target |
|-----|-----------|--------|
| `c3WIFI` / `c3BLU` | WiFi / BLE | ESP32-C3 SuperMini |
| `c6WIFI` / `c6BLU` | WiFi / BLE | DFRobot FireBeetle 2 ESP32-C6 Mini (mini L298N defaults) |
| `s3WIFI` / `s3BLU` | WiFi / BLE | ESP32-S3 |
| `devWIFI` / `devBLU` | WiFi / BLE | Classic ESP32 |

**Flags:** `HAXEL_WIFI` *or* `HAXEL_BLU` (mutually exclusive compile). Features: `HAXEL_FEATURE_LED=1`, `AUDIO=1`, `KNOBS=1`, `OLED=1`, and `HAXEL_FEATURE_MESH=1` on WiFi profiles.

**Important:** BLE envs must **not** pull AsyncWebServer. Shared JSON helpers live in `web/StateApi.*`. WiFi-only sources (`WebServer`, `CaptivePortal`, `ApiHandlers`) and `mesh/` are excluded via `build_src_filter` on BLE envs.

---

## Command Mode (Master + ESP-NOW Fleet)

Fixed-role multi-unit control configured at runtime via **Mesh Role (WiFi)** in Device settings (`0=Standalone`, `1=Master`, `2=Follower`). The Master's SoftAP portal commands up to ~10 Followers over ESP-NOW. Standalone BLE Haxels (`*BLU`) stay outside the fleet.

Flash via [`_tooling/uploader`](../../../_tooling/uploader/README.md) or:

```bat
pio run -e c3WIFI -t upload
pio run -e c3WIFI -t uploadfs
pio run -e c6WIFI -t upload
pio run -e c6WIFI -t uploadfs
```

**FireBeetle 2 ESP32-C6 Mini (22× fleet):** use **`c6WIFI`** (set **Mesh Role = Follower** in Device settings) — **mini L298N** on GPIO **16/17/19/20**, coin motors in parallel on MOTOR-A, M1N10 on MOTOR-B. Pin map: [`firmware/PinOut_C6_FireBeetle.md`](firmware/PinOut_C6_FireBeetle.md). Standalone BLE: **`c6BLU`**.

- **Master:** SoftAP locked to Wi-Fi channel 1, captive portal **Fleet** tab, `/json/fleet` API, broadcasts `STATE`/`AUDIO`/`ESTOP`, claims HELLO advertisers.
- **Follower:** no SoftAP UI; public HELLO until claimed; link-loss failsafe (~200 ms) stops motors; remote `AudioFrame` feeds audio-reactive patterns.
- **Protocol:** compact binary in `mesh/MeshProtocol.h` (not JSON over ESP-NOW). Config epochs via unicast `CONFIG_CHUNK` / `CONFIG_ACK`.
- Connect phone to Master SSID → Fleet tab shows cards, waveforms, claim/release, group play/stop/E-Stop.

---

## Runtime overview

- **Engine** (250 Hz FreeRTOS task): pattern → duty; LEDs use pre-floor pattern amp (`getPatternValue()`), not motor startup floor. Followers may inject mesh audio via `Engine::pushRemoteAudio()`.
- **HAL:** `IHapticDriver` + factory (MOSFET PWM, DRV2605L, etc.).
- **WiFi:** open AP `Haxel-XXXX` (MAC suffix), captive DNS → `192.168.4.1`, LittleFS UI in `firmware/data/`.
- **BLE:** GATT device uses the same `Haxel-XXXX` name as the SoftAP SSID; control from `Projects/Haxel/bluetooth.html` (**CONNECT BLE** in Chrome/Edge). Hosted BLE page loads `bluetooth.js` (safe `sync-request` hydration).
- **Patterns:** registry in firmware; IDs sync with `data/haptics.js` and hosted `Projects/Haxel/haptics.js`.

---

## Captive portal (WiFi)

### Unique SSID (MAC suffix)

`Config::generateApSsid_()` reads `ESP.getEfuseMac()` and builds `Haxel-%04X` so multiple boards do not collide.

### Open AP

`WiFi.softAP(ssid)` with no password → open network. Tx power set high for discoverability before `softAP`.

### Captive redirect

```mermaid
sequenceDiagram
    participant Client as Mobile Client / OS
    participant DNS as DNS Server (Port 53)
    participant Web as Web Server (Port 80)

    Client->>DNS: Resolve connectivitycheck.gstatic.com
    DNS-->>Client: Return 192.168.4.1 (Wildcard Resolution)
    Client->>Web: GET /generate_204 (Host: connectivitycheck.gstatic.com)
    Web-->>Client: 302 Found (Location: http://192.168.4.1/)
    Client->>Web: GET / (Host: 192.168.4.1)
    Web-->>Client: 200 OK (Serves index.html UI)
```

- DNS: `DNSServer` wildcard `*` → AP IP.
- HTTP: first handler redirects foreign `Host` headers to `http://192.168.4.1/` with no-cache headers; requests already aimed at the AP IP serve LittleFS.

Implementation: `firmware/src/web/CaptivePortal.cpp`, `WebServer.cpp`, `Config.cpp`.

---

## UI sync notes

- **Source of truth (WiFi portal behavior):** `firmware/data/` — edit there first, then sync shared assets into `public/Projects/Haxel/` (`main.js`, `haptics.js`, `compiler.js`, `emulator.js`, `manual.html` as needed). Hosted `index.html` / `bluetooth.html` keep their docs/hero chrome; portal control logic follows firmware.
- On-device WiFi portal: `firmware/data/` (must `uploadfs` after UI edits).
- Hosted WiFi/BLE pages: `public/Projects/Haxel/` (no reflash).
- BLE and WiFi SoftAP share the same `Haxel-XXXX` identity (`Config::apSsid()`).
- Device menu can rename that shared identity; firmware normalizes it to a discoverable `Haxel...` name and applies it after save + reboot.
- Default driver is **MOSFET**; telemetry actuator type defaults to **ERM**.
- BLE page must keep `#bleConnectBtn` / `#bleConnectBtnDoc` for Web Bluetooth pairing.
- BLE control is read-only during connection: the portal sends `sync-request`, receives multipart config plus current state, hydrates all controls, and only then unlocks writes. Never send browser defaults during connect.
- BLE custom patterns use chunked `{type:"custom-pattern", seq, total}` (not legacy `savePattern`).
- Driver kind integers must match `hal::DriverKind` (`MOSFET=4`, `DRV2605L=3`, …).

## Pattern and BLE ownership

- Add built-ins to one family in firmware/src/patterns (Rhythm, Alerts, Textures, Evolving or AudioReactive). Use PatternMath.h for parameter clamping. Add one entry to the catalog in Patterns.cpp. Its order is observable by the knob and display. Keep IDs stable and update the portal previews and host fixture together.
- PatternRegistry owns custom instances only. Repeating built-in registration must leave the catalog unchanged. A snapshot copies pointers, so validate custom entries under the evaluation lock before dereferencing them. Copy borrowed strings before releasing the lock. Never keep it held for filesystem or radio I/O. PatternStorage.cpp shares custom JSON serialization between the API and LittleFS.
- BleServer.cpp owns connection callbacks, the receive queue and pump. BleCommands.cpp handles messages on the housekeeping task. BleTelemetry.cpp sends notifications. Exclude all three from Wi-Fi environments. Keep state and configuration patch behavior in StateApi.cpp.
- A BLE write holds at most 511 bytes of JSON. Larger writes are dropped whole. PatternUpload.h accepts single messages or ordered chunks with stable id and total, up to 16384 code bytes. After rejection or disconnect, restart at sequence zero. The portal currently sends 48 characters per piece. Preserve sync-request and config-start/config-complete sequencing.
- Run node _tooling/regression.js from ESP32Codes with a C++17 capable host compiler. The catalog fixture tests 37 built-ins, 48 sample times each, and six stored pre-refactor values per pattern. Do not refresh these values without checking intended behavior. See [build and bench notes](../../Modularization.md#flagship-firmware).

## Startup and timing

- Keep device-lifetime objects in firmware/src/main.cpp in construction order. app/Startup.cpp mounts storage, loads settings, initializes the driver, restores playback and starts peripherals. app/Transport.cpp selects BLE or Wi-Fi and owns mesh roles, AP fallback, retries and broadcasts.
- app/Tasks.cpp owns FreeRTOS priorities, affinity, stacks, watchdog and deferred reboot. app/Cadence.h schedules 4 ms engine and 33 ms LED periods. Housekeeping pumps transport every 20 ms, polls controls and the active-low stop every 100 ms, refreshes display and broadcasts every 200 ms and checks Wi-Fi power every 30 seconds. These are nominal periods. The GPIO stop is polled.
- Run the cadence test through node _tooling/regression.js at ESP32Codes. Verify both c3BLU and c3WIFI budgets before promotion. On the bench check cold boot and restored playback, stop press/hold/release, mesh roles, AP recovery and BLE reconnect.

## Settings migration tests

Use node _tooling/test-modules.js haxel-settings from ESP32Codes after building c3BLU. The host compiles core/Config.cpp with ArduinoJson, a deterministic clock and an in-memory filesystem. Preserve real multi-pin H-bridge configurations. Only persist successful corrections. Check short writes and rename failures before updating lastSavedJson_. Keep unreadable and malformed input available for recovery.

## Boot and schema checks

app/Boot.h owns system, filesystem, configuration, hardware, transport and task ordering. An unreadable or incompatible config stops startup before motor initialization. An invalid runtime snapshot suppresses autoplay and runtime writes. Preserve the legacy custom pattern array reader and the portal array format when editing the versioned file envelope. Run node _tooling/test-modules.js haxel-boot haxel-settings haxel-runtime haxel-custom from ESP32Codes.

## Interrupted saves

Only committed files participate in startup. Boot.h discards the three reserved staging paths before configuration load. Use node _tooling/faults.js to verify config, runtime and custom pattern recovery. Verify motor state and stop behavior separately on physical hardware.

## Shared fields and persistence

Keep HTTP and BLE bin output and pin conflict serialization in firmware/src/web/StateFields.h. Preserve unavailable for HTTP and unavail for BLE. Keep compact state and pacing BLE-specific. Config, runtime and pattern persistence use SettingsPublish after schema checks. Run node _tooling/test-modules.js haxel-fields haxel-catalog plus full regression and both C3 builds after related changes.
