# PlatformIO Projects Overview

Numbered category layout under `PlatformIO/`:

- `00_SharedCode/`: Reusable local PlatformIO libraries. Include in a project's `platformio.ini` via `lib_extra_dirs = ../../../00_SharedCode`. Currently contains `WifiPortalLite` (fast-boot STA connect, `WIFI_PS_NONE`, fallback AP scan logging, non-blocking auto-reconnect, `resetReasonLabel`).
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
- Prefer splitting large firmware (>1,000 lines) into focused headers/modules in `src/` and extracting reusable networking/utility code into `00_SharedCode/`.
- Use the Web Uploader (`../_tooling/uploader/`) for interactive flashing and Board Setup.
- Do not run `npm run build` at the portfolio root; do not use emojis or em-dashes in docs/UI/code.
