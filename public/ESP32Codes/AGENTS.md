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
