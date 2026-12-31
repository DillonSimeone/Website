# DeafDoorbell — ESP-NOW Visual Doorbell Alert System

## Overview
An accessibility project for deaf individuals. A **Leader** ESP32-C3 with a MAX4466 analog electret microphone sits next to a door chime. When the chime sounds and exceeds a configurable audio threshold (~10ms detection window), the Leader broadcasts an ESP-NOW alert to all **Follower** ESP32-C3 units in the area, which immediately flash 8×8 WS2812B LED matrices and buzz vibration motors to provide a visual and tactile alert.

## Architecture
* **Shared Protocol (`shared/DoorbellProtocol.h`):** Single source of truth included by both `Leader` and `Follower` via `-I../shared` build flags.
* **Leader Node (`Leader/src/`):** Modularized into `Config.h`, `AudioEngine.h`, `EspNowManager.h`, `TelemetryLog.h`, `WebPortal.h`, and `main.cpp`. Uses single-pass MAX4466 ADC capture + IIR DC-blocking filter (`~3.2ms/chunk`), fast 3-chunk (`~9.6ms`) leaky debounce, `WIFI_PS_NONE`, and pure broadcast 4-packet bursts (`FF:FF:FF:FF:FF:FF`).
* **Follower Nodes (`Follower/src/`):** Modularized into `FollowerConfig.h`, `Animations.h`, and `main.cpp`. Runs on Channel 1 with `WIFI_PS_NONE`, asserts `MOTOR_PIN` at 0ms inside `onDataRecv()`, renders phase-aligned Frame 0 immediately in `loop()`, and relays mesh packets with TTL hop limiting.

## Hardware
* **Board:** ESP32-C3 SuperMini (both Leader and Follower)
* **Microphone:** MAX4466 analog mic on `GPIO 3` (`ADC1_CH3`), soft GND on `GPIO 4` (Leader only)
* **LEDs:** WS2812B 8×8 matrix (`64` LEDs) on `GPIO 5` (Follower only)
* **Motor:** Small vibration motor via transistor/MOSFET on `GPIO 3` (Follower only)
* **Status LED:** Onboard LED on `GPIO 8` (inverted logic)
* **Boot Button:** `GPIO 9` (Hold 3s on Follower to re-enter pairing mode)

## Source boundaries
- FollowerRadio.h owns receive, deferred pairing and forwarding, reconnect and radio heartbeat. AlertOutput.h owns the alert latch and motor cadence. MatrixDriver.cpp owns the timing-sensitive IRAM output routine. PairingButton.h handles reset. Keep the immediate motor pin write in the callback and frame rendering in the loop.
- WebPortal.h owns networking, route registration and OTA. PortalHttp.h provides chunked output and services audio during responses. PortalTelemetry.h owns JSON and CSV diagnostics. PortalControls.h owns changes, pairing and test alerts. Keep embedded page assets separate.
- Build Leader esp32c3, esp32c3-ota and leader-legacy and Follower esp32c3 and esp32c3-repeater. Bench checks are listed in ../../Modularization.md.

## Long uptime

Run node _tooling/test-modules.js doorbell-uptime from ESP32Codes. See [the virtual clock guide](../../../_tooling/tests/virtual-esp32/README.md#accelerated-uptime). Follower Uptime.h separates long-lived deadlines from short 32-bit elapsed intervals. Use esp_timer_get_time divided by 1000 for the former. Casting a wrapped millis() reading to a wider type loses earlier epochs. Keep the receive cache owned by the Wi-Fi callback. Preserve the immediate motor assertion. Never infer physical reliability or a historical incident's cause from virtual-time results alone.
