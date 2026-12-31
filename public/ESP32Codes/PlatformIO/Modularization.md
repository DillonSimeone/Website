# Firmware module guide and build comparison

These are development candidates, compiled without flashing. Original project sources are in revision 0974ff9d. Compare the same board, packages, partitions and flags before promotion. New include paths select family headers. Brace projects also removed unused libraries, so their totals describe the whole change and cannot isolate the effect of the source split.

## Build evidence

All values are bytes. Pinned espressif32 6.6.0, Arduino, C3 esp32c3 unless indicated. RAM is static usage out of 327680. Flash limit is 1310720 except for the CYD (3145728) and doorbell leaders (1966080). A filesystem image is separate. There are no heap, timing or electrical measurements here.

| Target | Original flash | New flash | Original RAM | New RAM |
| --- | ---: | ---: | ---: | ---: |
| HaxelCYDController esp32dev | 669245 | 668993 | 36784 | 36776 |
| DeafDoorbell Follower | 734754 | 734782 | 38508 | 38500 |
| Follower esp32c3-repeater | 732822 | 732864 | 38492 | 38492 |
| Leader | 959340 | 959340 | 59628 | 59628 |
| Leader esp32c3-ota | 959340 | 959340 | 59628 | 59628 |
| Leader leader-legacy | n/a | 960030 | n/a | 59644 |
| WebFastLed | 877574 | 884070 | 41524 | 41524 |
| cymaSpaceStarFFT | 285208 | 285028 | 22316 | 22252 |
| Prototype2 | 282006 | 281734 | 23364 | 23276 |
| Prototype3 | 282082 | 281842 | 24364 | 24268 |
| AudioLux | 294416 | 294262 | 22956 | 22884 |
| ledbrace | 280108 | 269540 | 14956 | 14124 |
| MidiLedBrace | 1042690 | 1031600 | 40212 | 39116 |

With a fresh cross-project object cache, building original Prototype2 then Prototype3 reused src/main.cpp.o and reported 282006 flash and 23364 RAM for both. Rebuilding Prototype3 in isolation produced the corrected baseline above. The uploader now shares downloaded packages only. Do not trust old binary reuse based solely on matching filenames, flags or a successful build. See [uploader verification](../_tooling/uploader/README.md#build-isolation).

## Before promotion

Run `node _tooling/regression.js` from ESP32Codes or **Run regression tests** in the uploader. The WebFastLed host test uses small Arduino and FastLED substitutes to check VM channels, assignments, nested functions and malformed delimiters. The reactive fixture checks peak bins, thresholds and PWM. Recorded replay covers WirelessHaptic and the BLE mic. Compile each changed consumer separately. Get explicit authorization before flashing.

- **CYD remote** uses the ESP32-2432S028R display and XPT2046 touch pins from platformio.ini and Controller.h. Controller.cpp merges BLE state, Display.cpp draws the main views, SettingsDisplay.cpp draws setup, Touch.cpp handles taps and sliders, HaxelBleClient.cpp owns NimBLE. Expect a scan at boot. Pair with a BLE Haxel and verify disconnect, rescan, slider release, staged pin and audio edits, and channel updates during the 600 ms edit window. Check calibration if taps miss. No C3 display build.
- **DeafDoorbell** retains the shared protocol, flash-resident pages, watchdog and radio recovery. See [node wiring and ownership](04_Communications/DeafDoorbell/AGENTS.md). Exercise a real chime and a test alert during a log download. Check first frame, motor cutoff, duplicate suppression, pairing reset and relay hop limit. Verify recovery after a radio interruption and test OTA separately.
- **WebFastLed** builds a 1441792-byte LittleFS image. Saved station settings persist. A fresh device starts its AP without hardcoded private station credentials. Connect to WFL and check the editor, WebSocket updates, saved patterns and GPIO 2 output. Set a larger count and confirm it applies only after reboot. Frame snapshots and synchronization cost flash. Profile heap and frame time before expanding the interpreter.
- **CymaSpace** is a family of experiments. See [shared input](03_Visuals_Art/CymaSpace/shared/MODULE.md). The first sketch prints timing without transmitting frames after setup. Prototype2 fills or fades 300 LEDs. Prototype3 moves up to 100 trails. AudioLux samples separately for each of 150 pixels, so a frame needs at least 7.68 seconds. Check the right microphone channel and pin mapping before diagnosing silence. C3 BCLK 3, WS 4 and data 5 are proposed wiring. Old GPIO 23 and 22 remain for classic ESP32 only.
- **Braces** use [shared input and motors](03_Visuals_Art/shared/MODULE.md). C3 data and SEL move from 16 and 17 to 3 and 10. Check both motors with outputs disconnected first. Confirm silence, negative peaks, saturation and mic loss. The 21-pixel sketch has no MIDI or motion dependency. The 49-pixel MIDI sketch requires BNO055 at 0x28 and sends orientation events. It no longer waits for a serial host. Its former FFT only produced an unused local color. The original blue and magenta interpolation remains. Check MIDI note release and brightness on hardware.

## Flagship firmware

C3 development candidates only. Each comparison uses the same project, environment, package versions, partition limits and project-local CLI build directory. Haxel uses pioarduino 61.04.00. Ember uses espressif32 6.6.0. Static RAM budget is 327680 bytes. Each Ember LittleFS image is 131072 bytes. These are image sizes, not free space.

| Environment | Original flash | New flash | Flash limit | Original RAM | New RAM |
| --- | ---: | ---: | ---: | ---: | ---: |
| Haxel c3BLU | 1193538 | 1194668 | 1769472 | 51700 | 51700 |
| Haxel c3WIFI | 1600818 | 1600994 | 1769472 | 71268 | 71276 |
| Ember esp32c3 | 1010076 | 1011734 | 1966080 | 59172 | 59172 |
| Ember audio | 1007540 | 1009052 | 1966080 | 59156 | 59156 |

The starting workspace already contained changes to BLE, portal and board contracts. The local comparison inputs are preserved under each firmware's ignored .pio/phase6-original-* snapshots and phase6-*-reference.json reports. Restore the snapshots in a separate copy of this workspace and omit the newly extracted files to rebuild that reference. Neither the current branch tip alone nor a browser baseline from before cache isolation is equivalent.

- [Haxel](02_Audio_Haptics/Haxel/AGENTS.md) retained built-in order, IDs and matching host output for 37 patterns across 48 inputs each. Six values per pattern are checked persistently along with range and finiteness across all 48. Bench-test BLE sync before writes, disconnect mid-upload, restart at chunk zero, switch patterns during telemetry, and check custom persistence after reboot. On Wi-Fi verify the pattern list and custom CRUD while the engine runs. Check haptic timing under load.
- [Ember](03_Visuals_Art/Ember/AGENTS.md) retained all 17 literal HTTP method/path registrations and 25 WebSocket actions. The host suite loads 49 showcase entries including the special Cymatic Cube path. Simulated audio, time, noise and lock operations cannot establish physical LED output or frame rate. Test captive redirection, HTTP and fragmented WebSocket edits, rejected expressions, pixel reductions, gate settings and live preset changes. Check OTA ownership separately on authorized test hardware.
- Run node _tooling/regression.js from ESP32Codes. Build c3BLU, c3WIFI, esp32c3 and audio, plus Ember buildfs. Do not flash without explicit authorization.

## Startup, visual replay and resource budgets

Development candidates measured against the preceding flagship builds, using the same project-local CLI environments, packages and partitions. All numbers are bytes. The configured budgets in [_tooling/budgets.json](../_tooling/budgets.json) are review thresholds. Both Ember filesystem images built at 131072 bytes each.

| C3 environment | Flash | Change | Flash budget left | Static RAM | Change | RAM budget left |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Haxel c3BLU | 1194812 | +144 | 17604 | 51692 | -8 | 2580 |
| Haxel c3WIFI | 1601250 | +256 | 20766 | 71276 | 0 | 2452 |
| Ember esp32c3 | 1011870 | +136 | 16226 | 59172 | 0 | 2268 |
| Ember audio | 1009188 | +136 | 18908 | 59164 | +8 | 2276 |

Local reference inputs are in the ignored .pio directories. Haxel uses phase7-main.cpp and phase7-*-reference.json. In a separate copy restore main.cpp and omit src/app to rebuild. Ember uses phase6-*-final.json and phase7 snapshots of AudioEngine.h, Renderer.h and PatternTune.h. Keep the original packet reference and the [Ember visual reference](../_tooling/replay/README.md) independent. The CLI ignores pioarduino merged image address rows when comparing resolved packages.

Haxel main.cpp owns startup order. The app directory separates hardware initialization, transport, task wiring and timing. The native test checks two 30-second cycles and stop edges. Ember replays 112320 recorded samples through the firmware FFT and three render paths. The host comparison against the original loops matched every frame. Bench verification is pending for Haxel boot, driver output, task timing and radio recovery, and Ember color conversion, frame rate, gate response and physical LEDs. No device was flashed.

## Settings migration and fault injection

Compared with the preceding C3 candidates using the same CLI environments, partitions and resolved packages. The inputs are the local ignored .pio/phase7-*-comparison.json reports and phase8 source snapshots of Config.cpp, AppState.h and SettingsStore.h. Both Ember LittleFS images built at 131072 bytes. No hardware was flashed.

| Environment | Flash bytes | Flash change | Static RAM bytes | RAM change | Budget |
| --- | ---: | ---: | ---: | ---: | --- |
| Haxel c3BLU | 1196182 | +1370 | 51692 | 0 | Pass |
| Haxel c3WIFI | 1602646 | +1396 | 71276 | 0 | Pass |
| Ember esp32c3 | 1013074 | +1204 | 59172 | 0 | Pass |
| Ember audio | 1010392 | +1204 | 59164 | 0 | Pass |

- Haxel tests cover legacy NONE and single-gate L298N conversion, multi-pin preservation, LED bounds, stop-pin persistence, write deduplication and migration retry. Failed reads and malformed JSON leave the on-disk input untouched during load.
- Ember tests cover old seven-field tunes, ten-field round trips, malformed values, reserved brightness zero, playlist alignment, both build defaults, failed staged reboot saves and recovery. The active configuration remains separate from staged edits.
- Storage simulation injects open, partial write and rename failures. Replacement assumes LittleFS supports rename over an existing file. Confirm repeated saves across resets on C3 hardware. Host tests cannot establish flash durability, concurrency under FreeRTOS, power-loss behavior or physical peripheral operation.
- I2S simulation checks install failure, pin failure cleanup and retry. ESP-NOW tests cover failed registration and retry on both callback APIs. See [test selection](../_tooling/uploader/README.md#test-affected) for commands and coverage limits.

## Virtual boot and versioned storage

All 18 affected C3 environments passed budget checks. Positive changes below are increases in bytes. Flagship comparisons use the phase8 checked reports. Other firmware uses phase9 reference reports from the same project-local benchmark directories. Original sources and INI snapshots are under each project's ignored .pio/phase9-original-* paths. Restore them in a separate copy and omit the new boot headers when reconstructing a reference.

| Firmware / environment | Flash | Change | Static RAM | Change |
| --- | ---: | ---: | ---: | ---: |
| WirelessHaptic leader / esp32c3 | 864690 | 374 | 41636 | 0 |
| WebFastLed / esp32c3 | 886236 | 2166 | 41524 | 0 |
| DeafDoorbell leader / esp32c3 | 959464 | 124 | 59628 | 0 |
| DeafDoorbell leader / esp32c3-ota | 959464 | 124 | 59628 | 0 |
| DeafDoorbell leader / leader-legacy | 960156 | 126 | 59644 | 0 |
| DeafDoorbell follower / esp32c3 | 735160 | 378 | 38500 | 0 |
| DeafDoorbell follower / esp32c3-repeater | 733244 | 380 | 38492 | 0 |
| LightBaton handle / esp32c3_mpu6050 | 1460428 | 366 | 59820 | 0 |
| LightBaton handle / esp32c3_mpu6500 | 1460428 | 366 | 59820 | 0 |
| ESP32HapticControl_INMP441 / esp32c3 | 824674 | 404 | 44196 | 0 |
| INMP411 autoDetect / esp32c3 | 276642 | 412 | 14084 | 0 |
| MAX7219 / esp32c3 | 805396 | 434 | 39996 | 0 |
| RobotController / esp32c3 | 809442 | 834 | 39452 | 0 |
| SignalForwarder / esp32-c3 | 985122 | 842 | 38300 | 0 |
| Haxel / c3BLU | 1196890 | 708 | 51692 | 0 |
| Haxel / c3WIFI | 1603466 | 820 | 71276 | 0 |
| Ember / audio | 1011994 | 1602 | 59172 | 8 |
| Ember / esp32c3 | 1014674 | 1600 | 59180 | 8 |

SignalForwarder originally failed to compile with its pinned Arduino core. Its comparison uses phase9-compatible.cpp with the same BLE string and channel-based LEDC repairs as the candidate. It supports six C3 PWM channels. Verify channel assignments and binary messages containing zeros on the bench. WebFastLed also gained temporary-file replacement. These measurements include boot and persistence changes together.

Both Ember filesystem images built at 131072 bytes each. WirelessHaptic leader and WebFastLed images built at 1441792 bytes each. These sizes are partition images. No device was flashed.

See the [virtual boot fixture](../_tooling/tests/virtual-esp32/README.md) and [per-store version contract](00_SharedCode/StorageSchema/MODULE.md). Test startup and recovery with physical boards before promotion. A rejected primary file stops Haxel and Ember before their portals start. The existing format-on-mount-failure policy is separate from schema validation. Protect real data with backups before testing recovery or downgrades.

## Power-loss recovery and readiness

C3 release builds compared with the preceding schema candidates under identical project-local CLI conditions. The ignored .pio/phase10-original-* snapshots preserve edited sources. The flagship references are phase9-*-checked.json. The WirelessHaptic leader reference is phase9-esp32c3-final.json. All five builds passed budgets.

| Environment | Flash bytes | Change | Static RAM bytes | Change | Filesystem image bytes |
| --- | ---: | ---: | ---: | ---: | ---: |
| Haxel c3BLU | 1196950 | +60 | 51692 | 0 | 524288 |
| Haxel c3WIFI | 1603526 | +60 | 71276 | 0 | 524288 |
| Ember esp32c3 | 1015566 | +892 | 59180 | 0 | 131072 |
| Ember audio | 1012848 | +854 | 59172 | 0 | 131072 |
| WirelessHaptic leader esp32c3 | 865132 | +442 | 41636 | 0 | 1441792 |

The [fault campaigns](../_tooling/tests/virtual-esp32/README.md#power-cut-campaigns) covered 264 interruption points across 11 scenarios. Ember now commits active name and code together. WirelessHaptic commits a complete alternate bank before selecting it. The legacy files and namespace may contain stale data after a downgrade. Preserve backups and use firmware compatible with the current stores. Two banks consume extra NVS space. JSON serialization requires temporary heap on Ember.

The [readiness workflow](../_tooling/uploader/README.md#promotion-readiness) was exercised through the uploader endpoint with Ember esp32c3 and its preceding measured baseline. The automatic gates passed. Hardware checks remain pending. No device was flashed or promoted.

## SuperMini C3 boot acceptance

Compared with the preceding power-loss recovery builds in the same C3 environments. Each build met its configured budget. Values are bytes. The reporter uses stack space in addition to static RAM. No portal assets changed.

| Target | Flash | Delta | Static RAM | Delta |
| --- | ---: | ---: | ---: | ---: |
| Haxel c3BLU | 1197634 | +684 | 51732 | +40 |
| Haxel c3WIFI | 1604216 | +690 | 71316 | +40 |
| Ember esp32c3 | 1016206 | +640 | 59212 | +32 |
| Ember audio | 1013496 | +648 | 59204 | +32 |
| WirelessHaptic leader esp32c3 | 865748 | +616 | 41660 | +24 |

The app descriptor digest matched the corresponding ELF for each measured image. The native reporter fixture feeds the production serial parser. HTTP tests exercise synthetic boards, cancellation, port exclusion and repeated boots. A separate pyserial loopback exercised the capture reader. The Ember esp32c3 uploader readiness run passed the automated gates including the 131072-byte LittleFS image and stopped at hardware checks pending.

See [device acceptance](../_tooling/uploader/README.md#device-acceptance) for the reset procedure and [C3BootReport](00_SharedCode/C3BootReport/MODULE.md) for the wire contract. No USB board was available during this run. USB enumeration across resets, actual boot timing and physical outputs still need bench verification.

## Ember Audio paired fixture run

The offline single-pixel fixture used the same application binary as the Ember audio promotion worker and a different LittleFS image. Compared with the preceding audio baseline, flash was 1013956 bytes (+460) and static RAM was 59212 bytes (+8). C3Bench responded to both phone pulses. Ember's median green bytes were 0, 50, 0, 49 and 0 across quiet, first pulse, gap, second pulse and recovery. The initial detector set an unreachable threshold after a background spike. A fresh run with the upper-quartile baseline passed all 18 stimulus samples. No physical light measurement was made. See [fixture procedure](../_tooling/bench/README.md).

## Exact source consolidation

Compared to the immediate pre-consolidation builds in esp32c3, using isolated object trees and shared packages. Sizes in bytes.

| Project | Flash before | Flash after | Static RAM before | Static RAM after |
| --- | ---: | ---: | ---: | ---: |
| audioSanityTest | 332498 | 332498 | 14544 | 14544 |
| TFT_Rainbow | 291480 | 291480 | 14280 | 14280 |
| ESP32NOW Sender | 696704 | 696712 | 37428 | 37436 |
| ESP32NOW Sender_DOITESP32 | 696704 | 696712 | 37428 | 37436 |

Removed the unused S3 pin map from the audio test and kept the display power constant local to TFT_Rainbow. Both sender environments now compile [one implementation](04_Communications/ESP32NOW/shared/MODULE.md). Initialization failure leaves the sender idle. Host tests cover sampling cadence, timer wrap and change threshold. No physical radio delivery, display wiring or audio input was verified in this comparison.

The exact duplicate audit covers source files under src of at least 500 bytes. Zero matches does not establish that every remaining algorithm is unique.

See [the follow-up overlap review](Overlap.md) for shared settings, networking, audio and radio changes and C3 measurements.
