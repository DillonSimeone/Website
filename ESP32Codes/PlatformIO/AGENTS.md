# PlatformIO Projects Overview

The uploader presents one searchable list. Existing physical paths under `PlatformIO/`:

- `00_SharedCode/`: Reusable local PlatformIO libraries. Include in a project's `platformio.ini` via `lib_extra_dirs = ../../../00_SharedCode`. See `00_SharedCode/README.md` for the module index. Includes `I2sAudioInput`, `EspNowPeer` and `WifiPortalLite` (fast-boot STA connect, `WIFI_PS_NONE`, fallback AP scan logging, non-blocking auto-reconnect, `resetReasonLabel`).
- `01_Starters_Tests/`: Basic board bring-up and sanity tests.
- `02_Audio_Haptics/`: Audio capture and haptic controllers (e.g., Haxel).
- `03_Visuals_Art/`: LED engines and visual art (e.g., Ember).
- `04_Communications/`: ESP-NOW, Wi-Fi servers, OSC, DeafDoorbell.
- `05_Robotics_Vehicles/`: Motion control, telemetry, vehicles.
- `06_Clocks/`: Assistive and visual clocks.
- `07_Cameras/`: ESP32-CAM and S3 camera projects.
- `08_Hardware_Specific/`: Board-specific builds (CYD, custom PCBs).

## Conventions

- Keep dependencies in `platformio.ini` (`lib_deps`).
- Apply the C3-first development, module size, sharing and promotion rules in `../AGENTS.md`. Keep family contracts local until unrelated products need them.
- Use the Web Uploader (`../_tooling/uploader/`) for interactive flashing and Board Setup.
- Do not run `npm run build` at the portfolio root; do not use emojis or em-dashes in docs/UI/code.

## Modular firmware
See [Modularization.md](Modularization.md) for target-specific tests, resource measurements and the cache collision. Keep CymaSpace and brace family code separate. The former samples 16-bit right-channel I2S at 10 kHz and the latter uses the left channel at 44.1 kHz. Neither uses the 32-bit I2sAudioInput contract.

See [Apotheosis handoff](Apotheosis.md) for starter creation, dependency tests and evidence. Keep [registry](lifecycle.json) IDs stable and follow [archive rules](Archive.md).

## Recovery and persistence

Read [Recovery.md](Recovery.md) before changing OTA validation, boot recovery or strap assignments. Preserve physical access to BOOT and reset. Check actual partition and bootloader support per target. Keep planned recovery features distinct from verified protections.

For continuous controls, separate live updates from persistence. Follow [SettingsPublish](00_SharedCode/SettingsPublish/MODULE.md) for per-stream dirty state, write throttling, retries and shutdown flushes. Run the full regression and fault campaigns. Never count a queued save as durable.

## Startup health and release images

For translation validation, review the independent Target expressions, signatures and primitive spellings alongside the source policy. Keep the exact header equality theorem and the unsampled 7,001 ms mutation. Preserve the 12-byte RTC layout and test every low-byte count across reset classes. The rollover proof assumes less than one full unsigned clock period between observations. Never claim compiler, hardware or RTC retention verification from the proof.

The authoritative startup decisions live in [StartupPolicy.lean](00_SharedCode/StartupHealth/StartupPolicy.lean). Follow [the generation workflow](00_SharedCode/StartupHealth/MODULE.md#verification). Run `node _tooling/startup-policy.js --write` after reviewed rule changes and commit both generated outputs with the source. Never regenerate in a regression or promotion job. Require Lean 4.22.0 for the full suite. Test wraparound and stall priority in the C++ adapter even when the Lean theorems pass.

Read [StartupHealth](00_SharedCode/StartupHealth/MODULE.md) and [the deployment workflow](../_tooling/uploader/README.md#build-a-silent-c3-application). Defer Arduino validation once per application. Run the repair gate before peripherals and pass measured product progress to the health service. Verify the linked override, two app slots and rollback-enabled bootloader for each SDK. Keep BLE and Wi-Fi repair separate. Preserve prior-image storage compatibility during trials.

Wrap application diagnostics in C3_TRACE and keep state changes outside its arguments. Retain serial protocols. When extending deployment.js, test the diagnostic and field variants separately. Check both budgets, the firmware map, ELF identity and telemetry strings. Run the full regression. Never check hardware boxes for the operator or equate a diagnostic build with its silent sibling.

Keep growth advisories separate from capacity. Run the benchmark with --check-budget. Exit 2 indicates a target overrun. Compare firmware.bin against the app slot as well as linked flash and static RAM against PlatformIO limits.
