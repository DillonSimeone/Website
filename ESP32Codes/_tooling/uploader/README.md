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

Uploader builds reuse tool downloads and project-local incremental output. Pinned official Espressif toolchains share uploader/packages/espressif32. Pioarduino uses the normal packages folder so its cleanup cannot remove the isolated tools. For exact official releases the uploader checks installed package metadata before asking PlatformIO to resolve missing dependencies. Initial builds may download missing versions. Project libraries still follow lib_deps and stay versioned by environment.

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
| **QUICK FLASH** | Reuses an existing `.pio/uploader/<env>/` binary when present |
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

## C3 development workflow

The project list is flat. Type words such as `motor ble` to require all search terms or choose one exact tag. Ember and Haxel shortcuts stay visible. Edit tags.json to map capability names to space-separated, case-sensitive project or family directory names. Restart the uploader after changes. Tags do not enable controls. Detected chips and saved environment choices take priority over the C3 default.

From ESP32Codes, run `node _tooling/audit.js` for the PlatformIO inventory, shared input hashes, C3 targets and identical source files of at least 500 bytes. A null shared hash indicates an unresolved input. An empty string means no recognized external source directory.

From a project directory containing platformio.ini, run the benchmark with the appropriate relative path. For example, in PlatformIO/01_Starters_Tests/BlinkTest on Windows:

```powershell
node ../../../_tooling/benchmark.js esp32c3 | Set-Content -Encoding utf8 "$env:TEMP/blink-reference.json"
node ../../../_tooling/benchmark.js esp32c3 "$env:TEMP/blink-reference.json"
```

The command only builds. Compare matching package versions and build conditions. A positive delta means more bytes used. Elapsed time includes dependency preparation. Runtime heap, timing, LittleFS and hardware behavior need separate measurements.

For BlinkTest, open the project folder in VS Code after building, then run Wokwi: Start Simulator. The C3 DevKitM fixture models 75 NeoPixels on GPIO 3. Only pixel zero should alternate red and off every 500 ms. This is a functional proxy for the SuperMini. Verify the physical board, power, radio and timing separately.

## Shared input checks

The uploader resolves local library includes under 00_SharedCode and hashes the selected modules plus sibling shared directories. Successful normal uploads record the input digest and firmware image digest inside the environment build directory. An absent or inconsistent record requires a rebuild. UART builds and filesystem uploads cannot certify a normal binary. The project notes list local modules for the selected environment. The audit JSON includes a consumers index by library and environment. Simple source exclusions such as Haxel’s Wi-Fi and BLE filters are honored. The scanner follows literal includes transitively, includes all branches of conditional compilation, and falls back to the full pool on computed includes. Local files still use timestamps. Custom build scripts, dynamic include paths and external package changes require a manual rebuild.

## Measuring a C3 firmware in the uploader

1. Select a C3 variant and expand **Benchmark C3 firmware** beneath Flash.
2. Choose **Build & measure**. Progress goes to the build log. The job runs a single PlatformIO environment in .pio/measure without accessing a port, staging setup files or writing the ordinary quick-flash image.
3. Choose **Save reference**. This stores one report per project path and environment in this browser. After an edit, build again to see current, reference, signed change and remaining bytes. Replace the reference explicitly when satisfied.
4. Recheck runtime behavior before promoting a build. Static RAM and flash do not measure heap, stack, latency or filesystem use. Elapsed time includes preparation and depends on cache state.

The uploader and CLI reject comparisons across different environments, boards, platforms, resolved package lists or memory limits. Keep flags and other build conditions equivalent. Compare only builds of the same intended variant. USB/UART choices in Board Setup do not change a benchmark.

## Board contracts v1

public/contracts.js supplies the fields for the Ember and Haxel Wi-Fi profiles. Each descriptor has a stable setup key, type, label, units, default and editability. GPIO descriptors also declare direction and legal choices. Groups express required pins, all-or-none assignments, mutually exclusive sources and dependent roles.

Update a field in the descriptor first. public/profiles.js maps the validated values to existing firmware wire keys. The browser and Node server independently construct the model. Never accept client-provided descriptors as authority. Keep transport selection in profiles.js and special controls in board.js. Current coverage includes GPIO, pixel count, brightness and cycle duration. The generated firmware headers cover the fields described below. Product-specific runtime configuration and portal rendering stay in the product.

## Firmware contracts

Run `node generate-contracts.js` from this directory after changing public/contracts.js or board profile pin lists. Commit the generated src/BoardContract.h files for Ember and Haxel. Run `node generate-contracts.js --check` to detect drift without writing files. The uploader tests also check these files. A standalone PlatformIO checkout needs no JavaScript runtime to compile the committed headers.

Ember uses generated LED pin masks, pixel counts, brightness limits and interval bounds. A stored brightness of zero remains a valid off state, while Board Setup starts at one. Preserve the factory cycle of five seconds separately from the setup preset of fifteen. The legacy audio environment keeps its 100-pixel startup count.

Haxel uses generated LED and C3 motor defaults and checks the LED count before narrowing it to an unsigned integer. Zero is allowed for a disabled strip. An enabled strip with a missing or nonpositive count uses the default. Counts above the configured maximum are capped. The BLE firmware does not expose the Wi-Fi setup page.

## Native module checks

From ESP32Codes, run `node _tooling/test-modules.js` with g++ on PATH or CXX pointing to a compatible compiler. It runs the WirelessHaptic packet fixtures, both mocked ESP-IDF callback signatures and a concurrent snapshot test. It also checks signed I2S conversion, partial reads, levels, smoothing, FFT input preparation, and BLE payload helpers. Physical microphone, radio, notification throughput and motor behavior require separate bench tests.

## Run regression tests

Use **Run regression tests** in the uploader header after changing uploader logic, processing, protocol or shared code, and before promotion. Hover for a reminder. This runs the same workspace suite as `node _tooling/regression.js` from ESP32Codes. It ignores the selected project, board and port. The server runs uploader and WAV tests, C++ host fixtures and recorded WirelessHaptic, BLE microphone and Ember visual replay. No board is required. It never builds firmware, flashes, or updates reference data.

Install a compiler supporting C++11 and C++17 (g++ on PATH or CXX pointing to the executable, C++17 for Haxel and settings fixtures) and build the WirelessHaptic leader's esp32c3 environment once for arduinoFFT. The migration tests use each firmware's installed ArduinoJson headers. Build Haxel c3BLU and Ember esp32c3 and audio once to populate their project-local .pio/libdeps directories. Restart the server after updating it or changing PATH. Expand **Test output** to inspect a run. Failures open it automatically. Fix the first failing stage and rerun. See [replay](../replay/README.md) for capture and reference handling.

The same-origin JSON POST to /api/regression has no command, path or target parameters. One run at a time per server, three minute limit. Keep this local development server on a trusted network. The suite checks logic and recorded behavior. Use **Build & measure** separately for board-specific compilation and resource comparisons.

## Build isolation

A shared object cache reused Prototype 2's main.cpp.o for Prototype 3. Never share compiled objects between projects. Uploader builds drop PLATFORMIO_BUILD_CACHE_DIR and keep incremental output under the current project. Old .pio/build images are ignored by Quick Flash. Expect a first rebuild. Normal uploader builds use .pio/uploader, UART uses .pio/uploader-uart, browser benchmarks use .pio/measure and CLI benchmarks use .pio/measure-cli. Keep the two benchmark paths separate from uploadable firmware. The browser keeps pre-isolation references under their original v1 keys and starts fresh with v2. Discard older suspect CLI references and remeasure from the preserved revision before promotion.

## Automated resource budgets

Select **Benchmark C3 firmware** and **Build & measure** to check flash and static RAM with firmware defaults. Device free uses the limits reported by PlatformIO. Budget left uses the configured caps. A negative number shows the overrun in bytes. Saving a reference changes only the comparison baseline in this browser. A project can be over budget even when it fits the device.

Edit _tooling/budgets.json using the exact directory relative to PlatformIO with forward slashes, then the environment name. Each override supplies both Flash and RAM in bytes. Caps cannot exceed the current build limits. Haxel and Ember C3 budgets reserve roughly 16 to 21 KiB of flash growth and 2 to 3 KiB of static RAM growth from the reference builds. Other environments use 95% of each reported limit. Review headroom deliberately when features grow. Static RAM excludes runtime heap and task stack allocations. Filesystem images have separate partition checks.

Normal firmware uploads report a warning in the build log when PlatformIO prints sizes. Budget checks never interrupt a flash. Cached Quick Flash and filesystem-only operations do not provide fresh application measurements. For a non-flashing promotion check, run the following from the firmware directory using its actual C3 environment name.

```powershell
node ../../../../_tooling/benchmark.js esp32c3 --check-budget
```

The example starts in Ember/firmware. An optional reference JSON path follows the environment. Standard output is the JSON report. Diagnostics go to standard error. With --check-budget the exit code is 2 for an overrun and 1 for build, configuration or comparison errors. Without the flag, overruns are advisory. The regression button also checks budget logic and Ember visual replay without compiling targets.

## Test affected

Use **Test affected** during development. It runs the equivalent of the first command below. The browser can select only the full or changed mode. Neither mode takes a board, shell command or path from the browser. Run these commands from ESP32Codes.

```powershell
node _tooling/regression.js --changed
node _tooling/regression.js --affected PlatformIO/03_Visuals_Art/Ember/firmware/src/SettingsStore.h
node _tooling/regression.js --affected PlatformIO/00_SharedCode/EspNowReceive/src/EspNowReceive.h
node _tooling/regression.js
```

- **Changed** compares this directory to Git HEAD, including staged, unstaged and non-ignored untracked files. It ignores the uploader selection. Missing Git access, no changes, removed files, unmapped inputs (including tooling), an unresolved dependency scan or unknown consumers trigger a full run. Read the first line of Test output for the decision.
- **Affected** takes one or more explicit ESP32Codes-relative paths on the CLI. Use it for an isolated check in a busy worktree. It considers only the paths you name. For shared libraries give the path to a file inside the module.
- **Full** remains the default and the pre-promotion check. Every mode runs the JS tests. A selective run chooses native fixtures and recorded replays from the project mappings and audit consumers. It prints affected C3 environments for separate builds. Host checks cannot establish that these targets compile.

The migration fixtures run the real settings loaders and serializers with synthetic data and an in-memory LittleFS substitute. Run `node _tooling/test-modules.js haxel-settings ember-settings ember-audio-settings` to focus on storage. Run `node _tooling/test-modules.js i2s-failures receiver-idf4 receiver-idf5` for driver initialization and callback errors. No test reads device settings or requires a connected board.

## Virtual boot and versioned setup

The full suite now includes the [virtual ESP32 boot scenarios](../tests/virtual-esp32/README.md). Build WebFastLed esp32c3 once as well as Haxel c3BLU, both Ember C3 environments and the WirelessHaptic leader to install the local test headers. No tests install dependencies or flash hardware.

New Haxel config.json and Ember settings.json setup images include schemaVersion 1. Named setups and transport JSON keep their existing contracts. Firmware accepts legacy settings and checks the marker before applying fields. If an unsupported primary file prevents the portal from starting, preserve the data and boot firmware compatible with its layout. Uploading a fresh filesystem can replace existing settings. See the [storage contract](../../PlatformIO/00_SharedCode/StorageSchema/MODULE.md).
