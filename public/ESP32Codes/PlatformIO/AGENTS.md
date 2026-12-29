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
