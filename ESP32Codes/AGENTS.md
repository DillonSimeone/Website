# ESP32 & Microcontroller Project Portfolio

This repository contains a collection of ESP32, ESP32-C3, and other microcontroller projects. The codebase is organized within a structured **PlatformIO** environment managed within categorized subdirectories.

## Product goals and boundaries

Make the Web Uploader the shortest path from a USB-connected board to working firmware. A person preparing a batch should be able to select the project, apply a reusable setup, flash, and verify serial output without remembering PlatformIO commands or editing source. Keep CLI builds available for automation and diagnostics.

- Treat Ember as a general programmable LED engine. A five-panel Bass Sun or Cymatic Cube build is a preset. Keep normal strip, matrix and sound-reactive workflows usable.
- Haxel is the haptic project. Preserve the Wi-Fi and Bluetooth transport distinction and show only controls that apply to the selected firmware.
- Keep named setups reusable across boards. Do not key them by MAC address. Treat chip detection as a check of the MCU family. It cannot verify attached sensors or their wiring.
- Preserve the comic styling, clear labels, keyboard support, reduced-motion handling and readable error states. Keep hardware details in Advanced or GPIO assignments. The serial monitor is for diagnostics. Device changes after flashing belong in the project's portal.
- Stay within the requested project and tooling paths. Do not change unrelated projects, portfolio cards or production build output. The separately hosted Ember page embeds the shared simulator.

## Implementation conventions

Apply these conventions to new and changed code. Keep unrelated formatting changes out of functional patches.

- Use UTF-8, LF, a final newline, spaces, explicit braces for multi-line control flow and one statement per line. Indent JavaScript, HTML, CSS and JSON by two spaces, C++ and Python by four. Follow existing build-file syntax.
- Use descriptive lowerCamelCase functions and variables in JS and C++, PascalCase types, snake_case in Python, and kebab-case CSS classes. Include units in timing and measurement names. Preserve existing wire keys and library APIs.
- Put rendering, audio analysis, settings, device I/O and uploader orchestration in focused modules. Keep event handlers short. Prefer one shared implementation for browser behavior and one authoritative schema for each setting. Avoid allocation, filesystem access and blocking logs in per-pixel loops.
- Validate browser input on the server and bound persisted values on the device. Preserve older profiles when extending schemas. Keep defaults, units, ranges and behavior aligned across uploader, simulator, firmware and captive portal. Test migrations and boundary values.
- Probe supported ESP32s before package preparation or writing. Refuse ambiguous targets and incompatible assignments. Isolate incompatible toolchains and build variants. Reuse current binaries, rebuild stale code and stage filesystem overrides in a temporary directory. Never commit per-device settings, backups, dependencies or build caches.
- Keep Ember portal source in `web_ui/`. Use the firmware sync script to regenerate compressed assets. Edit pattern definitions and matching browser previews together. Treat simulated microphone levels and LED power as estimates.

## Verification before handoff

- Run `node --test setup.test.js toolchains.test.js` from `_tooling/uploader` for uploader changes. Check changed browser scripts for syntax and test the affected interactions.
- Compile affected firmware targets with the uploader's shared package environment. Build LittleFS when changing the portal. Keep library dependencies in `platformio.ini`.
- Flash hardware only when requested. Confirm the target port and chip, use the requested setup, and verify boot, sensor input and performance on serial. Report what was measured, what was simulated and what remains unverified. Do not claim that a successful compile verifies wiring or visual output.

## Repository Structure (`/PlatformIO`)

Projects are organized into 8 numbered top-level category folders for easy discovery and clean maintenance:

### 1. [01_Starters_Tests](./PlatformIO/01_Starters_Tests/)
* **Purpose:** Basic board verification, hardware sandboxes, and starter templates.
* **Key Projects:** BlinkTest, PWMStatusLight, xYmotorLedStrip, and ESP32C3Starter.

### 2. [02_Audio_Haptics](./PlatformIO/02_Audio_Haptics/)
* **Purpose:** Audio processing, microphone sanity tests (INMP441, INMP411, MAX4466), and tactile/haptic feedback systems (Haxel, WirelessHaptic).
* **Key Projects:** Bluetooth Mic streaming, I2S Mic test, sound-reactive haptic controllers.

### 3. [03_Visuals_Art](./PlatformIO/03_Visuals_Art/)
* **Purpose:** LED animations, display drivers (TFT, OLED, MAX7219), and custom wearable electronics.
* **Key Projects:** CymaSpace FFT visualizers, Ember, LightBaton, CarrieBrainBadge, and WebFastLed.

### 4. [04_Communications](./PlatformIO/04_Communications/)
* **Purpose:** Wireless protocols including ESP-NOW, WiFi web servers, and OSC controls.
* **Key Projects:** DeafDoorbell Leader/Follower, ESP32NOW sender/receiver pairs, and Web-controlled PWM.

### ️ 5. [05_Robotics_Vehicles](./PlatformIO/05_Robotics_Vehicles/)
* **Purpose:** Motion control, custom telemetry gloves, and mobile vehicular systems.
* **Key Projects:** DataGlove (Main, Sender, Receiver), RatVehicle, camera drone wheels, and final course robotics.

### ⏰ 6. [06_Clocks](./PlatformIO/06_Clocks/)
* **Purpose:** Assistive technology and visual clock hardware.
* **Key Projects:** DeafClock and PCBClock.

### 7. [07_Cameras](./PlatformIO/07_Cameras/)
* **Purpose:** ESP32-CAM firmware, camera web server hosting, and streaming configurations.
* **Key Projects:** ESP32Cameras (ESP32S3 and FreeNove Wrover Dev).

### ️ 8. [08_Hardware_Specific](./PlatformIO/08_Hardware_Specific/)
* **Purpose:** Projects tailored for specific development boards (CYD, Cogworks Mini) or custom PCB verification.
* **Key Projects:** ESP32-2432S028R (CYD), CogworksMiniESP32C3, and Microcontroller2PCB2025Winter.

---

## Development Workflow

### Project Anatomy
Each project folder contains:
- `src/main.cpp`: The primary source code.
- `platformio.ini`: Project configuration (board, framework, and **library dependencies**).
- `upload.bat`: Often a one-click script — for Haxel this **launches the Web Uploader**; many other projects still call `pio` directly.

### Flashing firmware

#### Web Uploader (recommended)

Visual build/flash/monitor for any PlatformIO project under this tree (uploads LittleFS `data/` when configured):

1. Run [`_tooling/uploader/start-uploader.bat`](./_tooling/uploader/start-uploader.bat) (or a project's `upload.bat` that points at it).
2. Open **http://localhost:3567**.
3. Choose a project and, if needed, a port. Configure Board setup for supported profiles. Press **FLASH**.
4. Read the detected chip and selected environment in the log. After success the uploader opens the serial monitor. **STOP** cancels a running job. A filesystem upload replaces device-only settings and patterns.

Full guide: [`_tooling/uploader/README.md`](./_tooling/uploader/README.md).

#### Manual PlatformIO CLI

```bat
cd PlatformIO\<category>\<Project>
pio run -e <env> -t upload
pio run -e <env> -t uploadfs
pio device monitor
```

Skip `uploadfs` if the project has no LittleFS / `data/` UI.

### Adding New Projects
When adding a new project:
1. Identify the correct category folder (e.g., `03_Visuals_Art`).
2. Create a new directory for your project.
3. Include a `src/main.cpp` and a `platformio.ini`.
4. **Dependencies:** Do not add libraries manually. Instead, list them in `platformio.ini` under `lib_deps`. PlatformIO will automatically download and manage them.

### One-Click Upload Template (simple CLI)

Many projects use a minimal `upload.bat` that only runs PlatformIO:

```batch
@echo off
pio run --target upload
if %ERRORLEVEL% EQU 0 (
 timeout /t 2 /nobreak >nul
 pio device monitor
)
pause
```

For UI-heavy projects (LittleFS), prefer pointing `upload.bat` at the Web Uploader so `uploadfs` is not forgotten.

---

## ️ Infrastructure Notes
- **Library Management:** PlatformIO's `lib_deps` system is the source of truth for all external code.
- **MicroPython:** MicroPython experiments are located in the [MicroPython](./MicroPython/) root directory.
- **Web Uploader:** [`_tooling/uploader/`](./_tooling/uploader/) — Node + PlatformIO helper for catalog flash + serial.
