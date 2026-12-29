# ESP32 & Microcontroller Portfolio

PlatformIO projects live under `PlatformIO/` (see `PlatformIO/AGENTS.md`), MicroPython experiments under `MicroPython/`, and the Web Uploader under `_tooling/uploader/`.

## Boundaries & Product Rules
- Stay within requested project and tooling paths. Do not touch unrelated projects, portfolio cards, or production build output.
- **Ember** is a general programmable LED engine (Bass Sun / Cymatic Cube are presets). Keep portal source in `web_ui/` and regenerate compressed assets via `sync_webui.py`. Update pattern definitions and browser previews together.
- **Haxel** is the haptic project. Preserve Wi-Fi vs BLE transport separation and show only controls matching the selected firmware.
- Keep named uploader setups reusable across boards (never keyed by MAC). Chip detection checks MCU family only, not attached sensors or wiring.
- Keep hardware details in Advanced/GPIO setup. Serial monitor is for diagnostics; post-flash changes belong in the device portal.

## Conventions
- UTF-8, LF, final newline, explicit braces, one statement per line. Indent JS/HTML/CSS/JSON by 2 spaces, C++/Python by 4.
- `lowerCamelCase` (JS/C++), `PascalCase` types, `snake_case` (Python), `kebab-case` (CSS). Include units in timing/measurement names. Preserve existing wire keys and library APIs.
- Keep rendering, audio, settings, device I/O, and uploader logic in focused modules; avoid allocation, FS access, or blocking logs in per-pixel loops.
- Validate browser input server-side and clamp persisted values on device. Keep defaults/ranges aligned across uploader, simulator, firmware, and portal.
- List dependencies in `platformio.ini` (`lib_deps`). Put shared local libs in `PlatformIO/00_SharedCode/`. Never commit per-device settings, backups, dependencies, or build caches.
- Do not use emojis or em-dashes.

## Verification
- **Uploader changes:** `cd _tooling/uploader && node --test setup.test.js toolchains.test.js` and syntax-check edited JS.
- **Firmware changes:** compile with the uploader's shared package environment (`PLATFORMIO_CORE_DIR=F:\.platformio`, `PLATFORMIO_PACKAGES_DIR=F:\.platformio\uploader\packages\espressif32`). Build LittleFS when changing the portal.
- **Hardware:** flash only when requested. Confirm port and chip, verify boot/output on serial, and report what was measured vs unverified.

## Embedded development and promotion
- Prioritize the ESP32-C3 SuperMini lab. Build explicit C3 environments only by default. Compile other targets only when needed. Preserve board-specific profiles and existing environment names.
- Treat Ember and Haxel as flagship products with independent architectures, portals and test plans. Use a flat uploader catalog and capability tags in `_tooling/uploader/tags.json`. Tags describe project capabilities, never detected wiring or enabled controls. Keep project identity stable across moves.
- Keep every maintained firmware independently buildable. Keep startup and scheduling in main.cpp, usually under 150 lines. Aim for 100 to 400 lines per implementation. Review modules above 500 lines and document why executable modules above 1,000 lines stay together. Exclude generated assets. Keep small diagnostics simple.
- Separate hardware, processing, transport, settings, diagnostics and UI. Use focused headers and implementations. Pass explicit time, samples and configuration to host-testable logic. Allow unused features to compile out. Avoid blocking, allocation and filesystem access in time-critical paths.
- Share family protocols in a sibling shared/ directory with -I../shared. Promote proven cross-family behavior to 00_SharedCode after two consumers need it. Include Bluetooth in transport planning. Keep BLE, classic Bluetooth, Wi-Fi and ESP-NOW capabilities distinct.
- Give each shared module a MODULE.md with a clear name, at most two summary sentences, contract, consumers, resource costs, failure behavior and verification. Identify every affected consumer before changing a module. Keep compatible defaults and APIs, version breaking contracts, and migrate consumers explicitly.
- Prefer typed configuration descriptors for pins, units, types, ranges, behavior, editability and capability gates. Keep one authoritative definition. Generate views and validation tables as needed. Validate at every trust boundary. Version persistent settings and test migration. Document source and regeneration commands for generated files.
- Before substantial changes capture a reproducible reference revision and C3 resource baseline. Keep the reference available through promotion. Compare identical environments, dependencies, flags, partitions and clean or incremental conditions. Record flash, static RAM, budgets, behavior and applicable filesystem size. Distinguish compiled, simulated and hardware-verified evidence. Only promote after relevant checks pass.
- Document lifecycle, purpose, tested hardware, wiring, configuration, expected boot, troubleshooting, limitations and resource budgets for maintained firmware. Keep credentials and device-specific data outside shared examples and artifacts.

## Shared modules and generated firmware
- After changing uploader board contracts or GPIO profiles, run `node _tooling/uploader/generate-contracts.js` from ESP32Codes. Include the updated BoardContract.h files. Run the same command with `--check` to verify drift.
- Inspect `node _tooling/audit.js` and its consumers index before changing shared modules. Compile affected C3 environments. Keep Haxel Wi-Fi and BLE builds separate. Run `node _tooling/test-modules.js` with a C++11 host compiler for processing and radio changes.

## Recorded replay
- Run `node _tooling/regression.js` for WirelessHaptic or BLE microphone processing changes. Install the leader's esp32c3 dependencies first. See `_tooling/replay/README.md`.
- Preserve the recorded input and pre-change reference. Investigate mismatches before replacing any reference. Keep fresh hardware captures and per-run binaries out of version control.

## Regression and build isolation
- Run `node _tooling/regression.js` from ESP32Codes or **Run regression tests** in the uploader header after uploader, shared library, processing or protocol changes and before promotion. See _tooling/uploader/README.md for prerequisites. The command includes uploader, WAV, native and replay checks. It does not build targets or prove hardware behavior.
- Keep the server endpoint fixed to this suite. Never accept a browser-supplied command, executable, working directory or reference update. Add new host fixtures to _tooling/test-modules.js and JS suites to _tooling/regression.js.
- Share downloaded toolchains and packages only. Do not re-enable a cross-project object cache. The same source filename and flags can cause the wrong firmware to be linked. Keep Quick Flash, UART and benchmark directories isolated. See PlatformIO/Modularization.md for the measured example, lifecycle and bench checklist.

## Budget and visual regression checks

- Run node _tooling/regression.js after Ember rendering or audio changes. Preserve _tooling/replay/visual-reference.json separately from packet replay. Inspect the first differing mode and window before updating any fixture.
- Run _tooling/benchmark.js from each affected firmware directory with its explicit C3 environment and --check-budget before promotion. Use the relative path to the script. Exit 2 indicates a budget overrun. Keep _tooling/budgets.json independent of saved measurements. See _tooling/uploader/README.md for policy and limits.

## Migration, fault injection and selective regression

- Use node _tooling/regression.js --changed for development or --affected followed by explicit ESP32Codes-relative paths. Keep the default full run before promotion. See _tooling/uploader/README.md for dependencies and fallback behavior. The server may select only full or changed mode.
- Register native cases in _tooling/test-modules.js. Maintain project and module mappings in _tooling/affected.js and test them in affected.test.js. Use the live audit consumers for shared changes. Keep ambiguous coverage on the full suite.
- Exercise legacy settings with synthetic JSON through production loaders. Verify current values, a second load, and preservation of the previous file after failed writes. Keep the host doubles under _tooling/tests. Never ingest per-device credentials or mount a real device filesystem for these tests.

## Virtual boot and storage versions

- Use _tooling/tests/virtual-esp32 for new deterministic boot scenarios. Keep virtual APIs off production include paths. See its README for reset semantics and fixture boundaries. Run both Ember variants and Haxel boot tests after startup changes.
- Use PlatformIO/00_SharedCode/StorageSchema for persistent JSON settings and Preferences. Preserve unversioned inputs. Explicitly reject unsupported layouts before writing. Test a fresh boot, a legacy load, save and reboot, and a newer schema that must remain untouched. Update the uploader encoder alongside firmware settings changes. Keep wire payloads and storage versions independent.
- Run node _tooling/audit.js before shared edits. A StorageSchema change currently affects 18 C3 environments. Use the live consumers list for the actual build matrix.
