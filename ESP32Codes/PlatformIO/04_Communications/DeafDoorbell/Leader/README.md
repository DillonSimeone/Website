# DeafDoorbell / Leader Node

Master acoustic detector, ESP-NOW broadcast transmitter, and captive portal studio for the DeafDoorbell system.

## Hardware Specifications

- **Board:** `esp32-c3-devkitm-1` (ESP32-C3 SuperMini)
- **Platform:** `espressif32@6.6.0`
- **Framework:** `arduino`

## Pin Configuration

| Signal Name       | GPIO Pin | Notes                                    |
| :---------------- | :------- | :--------------------------------------- |
| `MIC_ANALOG_PIN`  | `3`      | MAX4466 `OUT` (`ADC1_CH3`)               |
| `MIC_GND_PIN`     | `4`      | Soft ground driven `LOW` for MAX4466 GND |
| `ONBOARD_LED_PIN` | `8`      | Inverted PWM audio/alert feedback LED    |

## Build & Upload

- **USB Flash & Monitor:** Run `upload.bat`
- **Build `.bin` for Web OTA (`http://192.168.4.1/update`):** Run `compile_bin.bat`

## Verification

Build esp32c3 for the standard transmitter. Use leader-legacy for legacy followers and esp32c3-ota for the OTA workflow. Check for leader readiness with debug logging enabled and confirm the portal or configured station is reachable. For missed alerts, verify microphone return, input level and detector settings before checking radio delivery.

Run node _tooling/regression.js from ESP32Codes. Build both roles when the shared protocol changes. Check a real alert end to end before release. See [resource policy](../../Apotheosis.md).
