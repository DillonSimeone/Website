# PlatformIO Web Uploader

Browser UI for compiling, flashing, and serial-monitoring any PlatformIO project under `public/ESP32Codes`. For projects with a `data/` folder (LittleFS), a full flash runs **`upload` then `uploadfs`** so firmware and the captive-portal UI stay in sync.

## Board Setup

Select **Ember** or **Haxel** at the top of the catalog. Choose a serial port if several USB devices are connected. **FLASH** resets and identifies the chip before package preparation. The uploader switches to the matching build automatically and checks the submitted setup against that board. Unavailable targets and incompatible settings stop the job before writing. Select the serial monitor after startup to see clock frequency, free heap, minimum free heap, uptime and FPS on updated Ember firmware.

The GPIO summary above the flash controls shows the next build’s assignments. Click a GPIO to focus its pin menu. **Edit pins & startup** opens the pin menus. Power, USB, NC and duplicate header labels are omitted. Check the [DFRobot diagram](https://www.farnell.com/datasheets/4316315.pdf#page=10) for physical locations. Ember has optional [five- and six-panel presets](../../PlatformIO/03_Visuals_Art/Ember/CUBE.md).

1. Assign functions from the pin menus. Choosing an existing function moves it. Use Unused to disconnect a function. Assign all three I²S signals together. Only choose SEL low for a mic with SEL wired to that GPIO.
2. **Audio reactive** enables the assigned mic. Switch it off to keep the wiring and run Cymatic Cube in ambient mode. For Ember, click a title to play it alone. Drag patterns from any library tab into the playlist or click **+**. Drop above another track to reorder. Set a common duration first, then override individual tracks (5–600 seconds). The first track plays on boot.
   Wi-Fi enables networking and OTA. The web UI and captive portal can be disabled separately. Disabling Wi-Fi disables both. USB flashing can restore them.
3. Edits enable setup automatically. Check **Include in flash** to apply the shown values unchanged. Use **Save as** for named setups in this browser and **Load setup** to switch between them or return to defaults. Turning setup off uses the project’s normal files.
4. Choose a port and **FLASH**. This replaces LittleFS and its saved settings. The server compares firmware.bin with source and configuration timestamps. It reuses current ESP32 binaries and stages settings separately for LittleFS. The server validates the profile and stages a temporary data directory under the project’s .pio folder for uploadfs. No settings are written to tracked data files.

**Haxel** supports c3WIFI (one MOSFET) and c6WIFI (jumpered L298N, four motor inputs), optional LED data and analog or I²S microphone. GPIO 8 is reserved for Haxel status. BLE targets skip filesystem upload. Other projects retain the normal upload flow.

Run `node --test setup.test.js toolchains.test.js` in this directory to check the profiles and staging.

## Shared dependencies

Uploader builds use PlatformIO’s download cache and share compiled objects under the PlatformIO core folder in uploader/objects. Pinned official Espressif toolchains share uploader/packages/espressif32. Pioarduino uses the normal packages folder so its cleanup cannot remove the isolated tools. For exact official releases the uploader checks installed package metadata before asking PlatformIO to resolve missing dependencies. Initial builds may download missing versions. Project libraries still follow lib_deps and stay versioned by environment.

## Quick start

1. Prerequisites: **Node.js**, **PlatformIO CLI** (`pio` on `PATH` or under `~/.platformio/penv`).
2. Double-click [`start-uploader.bat`](start-uploader.bat), **or** from this folder:

```bat
npm install
node start-wrapper.js
```

3. Open **http://localhost:3567** (the wrapper picks the next free port if 3567 is busy).
4. Pick a project from the catalog → review the GPIO settings → **FLASH**.

`firmware/upload.bat` inside Haxel (and similar projects) launches this same tool.

## UI walkthrough

| Control | What it does |
|--------|----------------|
| Project list | Scans `PlatformIO/` (+ MicroPython) for `platformio.ini` projects |
| ENV dropdown | PlatformIO environments from that project's `platformio.ini`, with feature-flag labels when present (e.g. Haxel `c3WIFILED_MASTER — WiFi · LED · Audio · Mesh Master`) |
| Port / Baud | Target serial port and monitor baud |
| **FLASH** | `pio run -t upload` (and `-t uploadfs` when that env needs LittleFS — WiFi/Master portals; skipped for BLE and mesh Followers) |
| **QUICK FLASH** | Reuses an existing `.pio/build/<env>/` binary when present |
| Serial monitor tab | Live `pio device monitor`; paused during flash, auto-resumes after |
| Kill | Stops the active build/monitor process |

### Haxel Command Mode (example)

In the catalog pick **Haxel/firmware**, then:

| ENV | Role | Flash notes |
|-----|------|-------------|
| `c3WIFILED_MASTER` | SoftAP portal + ESP-NOW fleet leader | upload + uploadfs |
| `c3WIFILED_FOLLOWER` | ESP-NOW follower (no portal) | upload only |
| `c3BLULED` | Standalone BLE (outside fleet) | upload only |
| `c3WIFILED` | Single-unit WiFi portal | upload + uploadfs |

```bat
cd PlatformIO\02_Audio_Haptics\Haxel\firmware
pio run -e c3WIFILED_MASTER -t upload
pio run -e c3WIFILED_MASTER -t uploadfs
pio run -e c3WIFILED_FOLLOWER -t upload
```

## Manual PlatformIO (no uploader)

From any project directory that has a `platformio.ini`:

```bat
pio run -e <env> -t upload
pio run -e <env> -t uploadfs
pio device monitor
```

### Download mode (ESP32-C3)

If upload fails or the COM port vanishes:

1. Hold **BOOT**
2. Press/release **RESET**
3. Release **BOOT**
4. Retry the flash

## Notes

- Workspace root for scanning is four levels above this folder (`public/ESP32Codes`’s parent context as resolved by `server.js`).
- The server forces UTF-8 for PlatformIO/esptool so Windows consoles do not choke on Unicode progress bars.
- Port default: `3567` (`PORT` env var overrides).

## Ember audio and Advanced

Choose a sound pattern and drag the meter marker to set its trigger in MAD units. Bass Sun starts above 1,000 MAD. Ramp maps the interval up to 7,000 MAD to 0–100% target fill by default. Drag the yellow peak to change that endpoint. With Ramp off, stronger sounds beyond the peak reduce the fill. Speed smooths the size response. Color transition sets the hue response time independently.

Open Advanced in Board setup to choose 80 or 160 MHz, serial reporting cadence and USB CDC on boot. Keep CDC enabled to monitor over native USB. Turning it off selects a separate UART0 build and requires a suitable serial connection. USB remains the default.

Ember reports render loops per second, LED transmissions per second, and active FPS based on time spent rendering and sending frames that actually reached the LED driver. Idle black frames can be skipped. CPU MHz is a clock measurement, not utilization.
