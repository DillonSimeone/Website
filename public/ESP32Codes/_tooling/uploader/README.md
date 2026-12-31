# PlatformIO Web Uploader

Browser UI for compiling, flashing and monitoring PlatformIO projects under `public/ESP32Codes`. A full flash includes LittleFS when required. On Ember C3 native USB with esptool 5+, the uploader writes firmware and filesystem in one connection.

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
| **FLASH** | Normally PlatformIO upload followed by uploadfs for filesystem profiles. Ember native USB uses the combined write described below. |
| **QUICK FLASH** | Reuses fresh application artifacts and stages settings separately. |
| Serial monitor tab | Pauses for flashing and retries the flashed port with RTS and DTR inactive. |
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

The C3 board editor labels GPIO2, GPIO8 and GPIO9 with reset-level guidance. The shared validator rejects GPIO9 for a mic data source, mic ground or SEL-low role, including when loading an older setup. Reassign the indicated role before uploading. The validator cannot see physical pulldowns. Check [C3 startup and recovery](../../PlatformIO/Recovery.md) before wiring.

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

Select **Benchmark C3 firmware** and **Build & measure**. Flash and static RAM use PlatformIO linked sizes and limits. App slot compares the actual firmware.bin with the smaller of the reported flash limit and the smallest OTA slot (factory partition on non-OTA layouts). Use this row for update headroom. Runtime stacks, heap and DMA allocations need separate measurements.

Project thresholds in _tooling/budgets.json and the default percentage are advisory. Crossing either shows growth without blocking readiness or deployment. Saving a browser reference changes only the comparison baseline. The target limits and filesystem partition checks still apply.

During upload, size lines provide linked figures only. Cached and filesystem-only operations may have no new measurements. For a non-flashing check including the final application image, run this from the firmware directory with its C3 environment.

```powershell
node ../../../../_tooling/benchmark.js esp32c3 --check-budget
```

The example starts in Ember/firmware. An optional reference JSON path follows the environment. Standard output is JSON. Diagnostics go to standard error. With --check-budget, exit 2 means a measured target or app partition overrun. Build, configuration and comparison errors return 1. The regression button tests this logic without compiling boards.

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

## Promotion readiness

Select a C3 environment and expand **Benchmark & promotion readiness**. Before changing firmware, use **Build & measure** and **Save reference** on a known-good build. Keep the reference until the candidate has been reviewed. To check a candidate, click **Check readiness**. The build log shows progress and **Stop build** cancels the worker. No board or serial port is needed.

The worker uses a fixed command and isolated .pio/promotion output. It checks generated contracts, the complete regression suite, power-cut evidence, the selected C3 firmware and target capacity including the final image. It builds a filesystem image for projects with a data directory or filesystem configuration. The input fingerprint covers the selected project, shared dependency digest and budgets, excluding build caches. The report records SHA-256 and byte size for each built image. The uploader never uses these images for Quick Flash.

| Decision | What to do |
| --- | --- |
| Blocked | Inspect the failed rows and build log. A changed input, missing campaign, failed compile, filesystem error, incompatible reference or overrun blocks readiness. Rerun after correcting the cause. |
| Reference required | Measure the preserved reference revision in this browser, then rerun the candidate. Do not substitute a new measurement of the candidate for a missing baseline. |
| Hardware checks pending | Confirm the actual build on the bench, including reboot, I/O, communication and interrupted-save behavior. Tick only verified items. |
| Ready for promotion | The automated checks passed, the saved reference was compatible and the operator recorded all hardware checks. Inspect the deltas and archive the report with the release decision. |

**Download JSON report** exports the current snapshot, including failed checks, image hashes, per-campaign counts, baseline deltas and any operator confirmation times. Confirmations apply to this run only. Switching environments or starting a new measurement clears the displayed report. Rerun after edits. A ready result does not flash a device, change the official firmware, replace a reference or restrict routine development flashing.

From a firmware directory, the following example runs the automated gates for Ember. Standard output contains JSON. Progress goes to standard error. Exit 0 means the automated checks passed, 2 means the report has blocked gates, and 1 means the worker could not complete. Browser reference comparison and manual checks are separate.

```powershell
node ../../../../_tooling/promotion.js esp32c3
```

For a focused non-flashing run from ESP32Codes, use `node _tooling/faults.js`. See [simulated faults](../tests/virtual-esp32/README.md#power-cut-campaigns). The readiness endpoint accepts a validated project and C3 environment only. It never accepts an executable, shell command, caller-supplied test list, confirmation or reference update.

## Device acceptance

Use a SuperMini C3 with an existing firmware, a data-capable USB cable, PlatformIO's pyserial and a working esptool. Secure any motors, lights and other attached loads first. A reset starts the installed firmware and can actuate outputs. Opening a serial connection can also reset some adapters.

1. Select the project and exact C3 environment. Scan ports, explicitly choose the connected USB port and stop all serial monitors. Auto-detect is unavailable for acceptance.
2. Open **Device acceptance**. **Listen for boot** opens a reader at 115200 baud for 18 seconds. Press RESET once. It sends no esptool probe and reports the chip as unverified. The ordinary monitor also highlights common startup faults and progress with [Boot] annotations.
3. **Reset & test** uses the existing read-only esptool chip probe to enter the loader and restart the board. **Test 3 boots** repeats that procedure with a fresh capture each time. The runner stops before another reset on any failure or inconclusive cycle. These tests do not write flash, send application commands or interrupt power. Cancel closes the reader. Port enumeration or a running probe can take several seconds to finish.
4. Save **Download JSON** with the run. Record physical observations separately, including wiring, supply, attached loads and firmware configuration. Rerun after changes. Switching selections clears the device panel. The acceptance report contains the selected port and parsed evidence. Raw serial output, USB serial numbers and MAC addresses are excluded. The ordinary monitor still displays raw output.
5. **Check readiness** can run before or after acceptance in the same selection. A reset report with matching project, environment and exact embedded ELF digest joins the promotion JSON. A matching unsuccessful run blocks that decision until retested. A different ELF stays excluded. The serial gate is supplemental. Manual bench checks remain necessary and must apply to the candidate. A new build can have a different ELF even with similar source. Never substitute a promotion build for the normal flashing path.

| Firmware | Environments | Measured activity | Verify on the bench |
| --- | --- | --- | --- |
| Haxel | c3WIFI, c3BLU | Engine ticks and fault state | Correct transport, safe idle, commanded motor output and stop |
| Ember | esp32c3, audio | Render iterations and lockout state | Actual pixel output, portal, pattern and applicable microphone response |
| WirelessHaptic leader | esp32c3 | ESP-NOW packets accepted for sending | Known sound input, receiver response and loss behavior |

Each reset cycle needs a C3 probe, the requested firmware variant, a known healthy reset cause, at least three reports over two seconds, two counter advances and no detected faults. Repeated boot IDs between cycles, changing firmware, resets within a capture, panic, watchdog, brownout, storage or driver errors and four seconds of stalled progress or lost heartbeat fail the test. Reports are emitted during the first 40 seconds only. A silent port, old firmware or other C3 project cannot produce a pass. Check port ownership, USB CDC settings, boot timing and the selected build. If the probe changes the COM number, scan again and select the new port.

A serial pass describes activity on the running firmware. The local image labels compare the reported digest with the app descriptor in .pio/uploader, .pio/uploader-uart and .pio/promotion. This comparison cannot authenticate a board or prove source freshness, filesystem contents, physical signals, radio delivery or cold power-loss recovery.

The fixed POST /api/acceptance endpoint accepts projectDir, env, port, mode (listen or reset) and cycles (1, or 3 for reset). Only use the uploader on a trusted local machine. The regression suite exercises this endpoint with simulated devices and the native C++ reporter with a fake serial sink. It never opens a hardware port. For a focused run from the uploader directory use `node --test setup.test.js toolchains.test.js acceptance.test.js`.

## C3Bench physical checks

Select [C3Bench](../../PlatformIO/01_Starters_Tests/C3Bench/README.md) for the dedicated GPIO 5 WS2812 and direct-plug MAX4466 fixture (OUT on GPIO 3, GND on GPIO 4, VCC on 3V3). The firmware holds GPIO 4 low, so leave it dedicated to the microphone return. Use **LED & mic baseline** without sound, **Phone vibration** for a desktop-audio-triggered phone or **Speaker tones** for an acoustic frequency check. Playback happens on the uploader PC. The Windows batch runner also supports guided voice stimulus. Select the port explicitly and run only one reader. Use Download JSON to save the visual response and measurements.

The fixture modes inspect, phone and tones use one cycle and the same acceptance lock. Only C3Bench esp32c3 can invoke them. The fixed Python worker accepts native Espressif USB and checks the versioned stream before sending BENCHLED. It never flashes or changes system volume. An ADC window count in a boot test proves scheduling even when every reading is clipped. Keep physical evidence separate from promotion and boot status. For a new target, verify its own hardware profile before adding controls.

## Ember Audio hardware evidence

See [Ember Audio on C3Bench](../bench/README.md) for dedicated fixture installation, testing, reporting and restoration. The Ember audio environment alone exposes Test Ember response. The fixed ember-phone mode restarts the selected native USB C3 and uses the PC's current playback device. No upload is performed by acceptance or readiness.

Readiness can include the C3Bench control and Ember response together. A fixture control can also be attached from the batch runner's local JSON. Review port and timestamps. C3Bench proves the rig's behavior. Ember response requires the candidate ELF. Matching failures block the report and a pending Ember observation keeps hardware checks pending. A later run must earn its own visual confirmation. Other projects keep their existing readiness checks.

## Project lifecycle

From ESP32Codes run `node _tooling/new-firmware.js PulseMeter` for a new C3 experiment. Reload the catalog. Filter by stage or search a stable ID alongside capability tags. Hover a historical entry for its rationale. Archived paths remain selectable to preserve named setups. A stage describes maintenance intent. Chip detection cannot verify wiring or physical acceptance.

Use `node _tooling/audit.js --check` to validate inventory changes. See the [developer guide](../../apotheosis/index.html) for a local rehearsal with historical measurements and the [handoff](../../PlatformIO/Apotheosis.md) for the actual workflow.

### Intentional restarts

The live diagnostics parser accepts HYGIENE_REBOOT only alongside a software reset. Startup faults and unexpected boot changes still fail acceptance. The regression suite checks the handoff policy. Use the separate [Jumperless fixture and bounded restart verifier](../jumperless/README.md) for physical cycles. The V5 USB ports belong to the matrix and are not native Espressif flash ports.

## Startup policy regression prerequisite

Install [Lean 4.22.0](https://github.com/leanprover/lean4/releases/tag/v4.22.0) for full regression, promotion and selections containing startup-health. Set LEAN to the executable path, extract the Windows release under %LOCALAPPDATA%\\Apotheosis, or put this version on PATH. Restart the uploader after changing its environment. The checker uses the standard library and the existing CXX or g++ compiler. It downloads nothing.

Run `node _tooling/startup-policy.js` to diagnose a proof or generated file failure. See [StartupHealth](../../PlatformIO/00_SharedCode/StartupHealth/MODULE.md#verification) before regenerating. Readiness requires one successful proof result plus native fault injection and both replays. The browser simulator and temporary negative controls cannot substitute for a current generated header. Quick Flash and regular PlatformIO builds use the checked-in header.

## Build a silent C3 application

Restart the uploader after updating the server. Use the diagnostic image for development and device acceptance. Quick Flash builds a diagnostic image even after a field download.

1. Preserve a compatible reference and run **Check readiness** for the intended project and C3 environment. Review the budget and regression evidence. Attach the required device evidence and only confirm observations made on that candidate. For startup-protected profiles, follow the [physical rollback and repair trials](../../PlatformIO/Recovery.md).
2. When the decision is **Ready for promotion**, choose **Build silent deployment image**. The supported list in deployment.js covers 14 C3 profiles. Unsupported builds have no field button. Recheck readiness after restarting the server, changing inputs or checking another candidate.
3. Save the downloaded application and the updated readiness JSON together. Compare the application's SHA-256 with fieldSha256. This is an application only. It excludes the bootloader, partition table and filesystem. The action neither flashes hardware nor promotes a release.
4. Test the exact silent image on a spare before rollout. Check cold boot, normal operation, recovery, idle behavior and application log silence. Keep the previous working binary and compatible settings. A diagnostic ELF or a simulation cannot establish these results.

The server rechecks the latest candidate, confirmations and source fingerprint. It builds under .pio/deployment with APOTHEOSIS_FIELD=1 and CORE_DEBUG_LEVEL=0 and checks the budget, package compatibility, distinct ELF identity and known telemetry markers. Application diagnostics including C3BootReport compile out. Serial data protocols stay functional. Boot ROM, bootloader, SDK panic and third-party output may still appear. Silence is a build property, never a persisted user setting.

## Ember C3 native USB

Restart the server and refresh the browser after changing uploader code. Select the board port explicitly. Both Ember C3 profiles on confirmed 303A:1001 native USB with esptool 5+ use USB reset for connection, verify the port and min_spiffs layout, and write bootloader, partitions, OTA initializer, application and LittleFS together. This replaces device settings. The final watchdog reset is deliberate and separate from software rejuvenation. The monitor retries the same port for a bounded interval. Re-select the port if Windows assigns a new number. A successful write alone does not establish boot or device acceptance. USB bridges and older tools retain their existing paths.

## Ember preview power

The main preview and Current, Average and Max share the same brightness-scaled channels. Thumbnail animations do not contribute. Expand the 5 V line to set current per full channel and idle current per pixel for this tab. Calibration never enters firmware settings. The default of 12 mA per channel is an assumption based on the [WS2812B-V5/W test current](https://www.world-semi.com/web/userfiles/productfile/WS2812B_V5WDatasheet_V6.1_EN.pdf). Idle defaults to zero until calibrated. Excludes controller, conversion loss and cable drop.

Each frame uses up to 1,200 pixels per line. Match PixelOutput.h by summing the rounded linear RGB bytes before canvas glow, computing the 9,000-count limiter when enabled, and shifting each channel product right by eight bits. Multiply the packed sum by the channel mA divided by 255, add idle mA per pixel, multiply by output lines, then convert to amps and multiply by 5 for watts. Average is per sampled frame. Max is the highest observed frame. A new preview, source or calibration resets history. Pausing freezes it. Use a meter for actual consumption. Preview audio and patterns approximate the device.

Hover a toggle or focus its help button to reach the [Ember simulator](https://dillonsimeone.com/Projects/Ember/index.html#simulator). Turning off Wi-Fi disables the access point field and clears Local control selection while retaining entered values in the browser.
