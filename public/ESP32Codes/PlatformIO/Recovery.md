# C3 startup and recovery

## What runs today

Use the uploader's GPIO setup for Ember and Haxel Wi-Fi. Browser and server share the rules in `_tooling/uploader/public/contracts.js`. On C3, avoid GPIO9 for a microphone data source, soft ground or SEL-low connection. The uploader rejects these assignments because the external circuit can hold BOOT low. It cannot detect actual pull resistors. For other roles, check the setup warnings and test cold power-on with the peripherals attached. GPIO2 should be high to reduce glitches. GPIO8 must be high for download when GPIO9 is low. See the [Espressif boot table](https://docs.espressif.com/projects/esp-hardware-design-guidelines/en/latest/esp32c3/schematic-checklist.html#strapping-pins).

A ROM brownout before application startup cannot be fixed by a recovery portal. Check supply and ground at the module under load before investigating firmware. See the [Jumperless bench](../_tooling/jumperless/README.md).

## OTA acceptance on C3

Ember (esp32c3 and audio), Haxel (c3WIFI and c3BLU) and DeafDoorbell Leader call [StartupHealth](00_SharedCode/StartupHealth/MODULE.md) before product setup. Other devices using FieldTrace only have the log switch. Rebuild the full supported C3 bootloader and partition table on a spare board before depending on automatic fallback. OTA cannot upgrade an older bootloader by sending an application image.

The installed Arduino-ESP32 2.0.14 and 4.0.0 C3 SDKs provide the early verification hook. Our strong verifyRollbackLater override defers the framework's normal startup confirmation. Pending images require 30 seconds of progressing health from the first service call. A five-second progress gap, failed setup, unhealthy product or failed confirmation requests rollback when possible. A one-shot ESP timer covers a stalled loop or setup for 60 seconds, including initialization time. It runs on a separate task and cannot rescue a stopped scheduler. Keep hardware watchdogs enabled. This is application policy. The [IDF rollback state machine](https://docs.espressif.com/projects/esp-idf/en/stable/esp32c3/api-reference/system/ota.html#app-rollback) reacts to reset and has no 30-second timer of its own.

Ember and Leader use min_spiffs.csv with two 0x1E0000 app slots. Haxel has two 0x1B0000 slots. Keep settings readable by the previous image. Rolling back the application does not restore shared LittleFS, NVS or portal assets. Do not pair a destructive schema migration or untested filesystem rewrite with an OTA trial.

## Crash recovery

A checked 12-byte RTC record tracks the image and initial progress. Three consecutive early panic, watchdog or marked deadline resets enter repair before product hardware initialization. A known image clears the record after ten seconds of healthy progress. Pending images stay armed until accepted. This counts consecutive failed starts, not a sliding ten-second wall-clock window. A new image, cold boot or intentional reboot breaks the streak. An explicit failing startup can request repair immediately if no rollback is available. Bootloader decisions take priority on reset. Recovery depends on RTC retention, an executable application, power and the normal Arduino runtime reaching setup.

Product drivers are skipped during recovery. Fit external pulls for safe motor-off behavior during reset. No recovery code can guarantee a safe output level before the MCU starts.

* Wi-Fi builds offer a temporary C3-Repair network. Connect locally and open http://192.168.4.1/ for the image identifier, failure count and reset code. This open, read-only diagnostic endpoint exposes no credentials, configuration, OTA or control routes.
* Haxel BLE advertises a C3-Repair name without starting its normal control service or Wi-Fi. The name identifies the image. Use USB for repair.
* Radio service expires after five minutes. Hold the physical BOOT button for at least three seconds and release it to retry. Release before reset to avoid entering the ROM loader. For reflashing use USB download mode. No recovery action erases credentials.

## Required physical trials before deployment

1. On an independently powered spare with rollback-capable bootloader, install a known good A, then upload healthy B. Verify PENDING_VERIFY before 30 seconds and VALID afterwards, without requiring a serial listener.
2. Repeat with a crashing or stalled B. Verify the booted partition and application digest after rollback, then verify A still reads its settings. Repeat with interrupted power and no available fallback.
3. Induce three early watchdog resets in an already validated test image. Check that peripheral initialization is skipped, radio type matches the product, no remote write works, and physical retry exits recovery.
4. Repeat a smoke test with the separate silent application binary and check external outputs on startup. No physical A/B or boot-loop result is claimed by the host tests.

## Live settings measurements

The [write window](00_SharedCode/SettingsPublish/MODULE.md) limits automatic saves for Ember settings, Haxel runtime and WebFastLed brightness. The host WebFastLed fixture sends 300 changes at 33 ms intervals across millis rollover, checks zero commits during the drag and one after settling, and verifies the last brightness. This counts file publications. Physical erase cycles depend on LittleFS.

Local C3 measurements use the working tree based on 87575e3e, including existing uncommitted changes. Each product used its uploader packages and a project-local .pio/wear build directory. The baseline was clean and the follow-up incremental with identical environment flags. Compare linked sizes only. All five met the configured budgets. Hardware validation remains outstanding.

| Target | Flash before (B) | Flash after (B) | RAM before (B) | RAM after (B) |
| --- | ---: | ---: | ---: | ---: |
| Ember esp32c3 | 1017944 | 1018036 | 59252 | 59260 |
| Ember audio | 1015706 | 1015798 | 59252 | 59260 |
| Haxel c3WIFI | 1605302 | 1605102 | 71356 | 71364 |
| Haxel c3BLU | 1198352 | 1198152 | 51780 | 51788 |
| WebFastLed esp32c3 | 886484 | 887382 | 41548 | 41572 |

## Startup and field builds

The same working tree based on 87575e3e includes the live settings changes above. Before startup protection, diagnostic flash and static RAM in bytes were 1018036 / 59260 for Ember, 1015798 / 59260 for Ember audio, 1605102 / 71364 for Haxel Wi-Fi, 1198152 / 51788 for BLE and 960904 / 59708 for Leader esp32c3.

These local C3 builds used the uploader package environment. The incremental diagnostic builds used .pio/wear. Separate .pio/deployment builds enabled APOTHEOSIS_FIELD and set CORE_DEBUG_LEVEL to zero. All pairs passed the budget, resolved package and application identity checks. The six protected profiles linked the deferred verification hook in both variants. The remaining eight profiles use the log switch only. Values are linked bytes. Timing and physical recovery are unmeasured.

| C3 target | Diagnostic flash | Diagnostic RAM | Field flash | Field RAM |
| --- | ---: | ---: | ---: | ---: |
| DeafDoorbell / Follower esp32c3 | 736620 | 38676 | 717720 | 38404 |
| DeafDoorbell / Follower esp32c3-repeater | 734692 | 38676 | 715740 | 38396 |
| ESP32NOW / Sender esp32c3 | 696712 | 37436 | 676390 | 37220 |
| WebFastLed esp32c3 | 887382 | 41572 | 861626 | 41364 |
| esp32c3_ble_mic esp32c3 | 519246 | 23588 | 506850 | 23276 |
| WirelessHaptic / ESP32_AudioHaptic_Leader esp32c3 | 865942 | 41684 | 833138 | 41404 |
| WirelessHaptic / ESP32_AudioHaptic_Follower_Simple esp32c3 | 713280 | 37684 | 680384 | 37244 |
| WirelessHaptic / ESP32_AudioHaptic_Follower_DRV2605L esp32c3 | 731916 | 37924 | 701658 | 37484 |
| Ember esp32c3 | 1019692 | 59284 | 1011170 | 59148 |
| Ember audio | 1017456 | 59284 | 1009880 | 59132 |
| Haxel c3WIFI | 1620806 | 71388 | 1548244 | 71204 |
| Haxel c3BLU | 1199184 | 51812 | 1130454 | 51636 |
| DeafDoorbell / Leader esp32c3 | 962674 | 59732 | 928228 | 59444 |
| DeafDoorbell / Leader leader-legacy | 963366 | 59748 | 928918 | 59460 |

## Lean startup policy measurements

[StartupPolicy.lean](00_SharedCode/StartupHealth/StartupPolicy.lean) now generates the two decision functions used by the C3 adapter. See [StartupHealth](00_SharedCode/StartupHealth/MODULE.md) for regeneration and the limits of the proof. The table above is the pre-generation reference. These follow-up measurements use the same working tree base, profile flags, package versions and slot sizes. Builds included clean and incremental compilation, so compare linked sizes only.

| C3 profile | Diagnostic flash (B) | Change (B) | Field flash (B) | Change (B) |
| --- | ---: | ---: | ---: | ---: |
| Ember esp32c3 | 1019718 | +26 | 1011198 | +28 |
| Ember audio | 1017482 | +26 | 1009908 | +28 |
| Haxel c3WIFI | 1620864 | +58 | 1548292 | +48 |
| Haxel c3BLU | 1199236 | +52 | 1130504 | +50 |
| DeafDoorbell Leader esp32c3 | 962704 | +30 | 928250 | +22 |
| DeafDoorbell Leader leader-legacy | 963396 | +30 | 928940 | +22 |
| DeafDoorbell Leader esp32c3-ota | 962704 | +30 | Unsupported | |

All 18 diagnostic and six field builds passed their budgets. Static RAM was unchanged throughout. Eleven indirect consumers only use the tracing header and showed no linked size change. The protected builds retained the deferred verification hook. The host checks exercise the Lean rules, generated C++ and simulated adapter. See the later physical C3 bench evidence for rollback. Repair mode still requires its own trials.

## C3 capacity after startup proofs and Ember DMA

Shared uploader packages, original optimization flags. All numbers are bytes. These builds are compile evidence only. Ember has two 1,966,080-byte OTA slots on its 4 MiB layout. Growth thresholds are advisory.

| Ember profile | Previous linked flash / RAM | Current linked flash / RAM | firmware.bin | Slot free |
| --- | ---: | ---: | ---: | ---: |
| esp32c3 diagnostic | 1019718 / 59284 | 1033314 / 59540 | 1090112 | 875968 |
| audio diagnostic | 1017482 / 59284 | 1031070 / 59532 | 1087264 | 878816 |
| esp32c3 field | 1011198 / 59148 | 1024518 / 59380 | 1080128 | 885952 |
| audio field | 1009908 / 59132 | 1023246 / 59364 | 1078528 | 887552 |

Runtime DMA buffer and driver allocations are separate from static RAM. Test radio coexistence and USB reset on hardware before promotion.

## Physical C3 bench evidence

A dedicated ESP32-C3 revision 0.4 with 4 MiB flash on native USB passed both [bench trials](../_tooling/bench/rollback/README.md) with espressif32 6.6.0. Keep the test apps separate from product promotion.

| Run | Observed evidence | Application ELF SHA-256 |
| --- | --- | --- |
| Rejuvenation | Power-on plus 20 distinct successful esp_restart boots, 184 boot reports, matching RTC checkpoints and hygiene intent | 315e90c5d724aa8b0cc44e809805efd78fcf46723ebee8efd5eabddff8a1319a |
| Known good A | Wi-Fi transfer of 734,032 bytes from USB-installed app0 into app1, VALID after shared startup checks | 857dcdc48b8daff6bc36f0aa0c93c8b80cf583323a0bd4ede4b577af53139677 |
| Unconfirmed B | Wi-Fi transfer of 729,024 bytes into app0, PENDING_VERIFY with valid fallback, automatic reset at 5 s, ABORTED | 9cbd0748242069cd43e90f4f5f1e3678b3376fc7a1b786c05711731003f1671a |
| Restored A | app1 VALID, app0 ABORTED, exact prior A digest | 857dcdc48b8daff6bc36f0aa0c93c8b80cf583323a0bd4ede4b577af53139677 |

The first attempt to bootstrap A by redundantly selecting the current USB app did not establish a valid fallback. The successful procedure used the stock initializer and a separate healthy OTA transfer. B never called the explicit rollback API. USB carried control and evidence, while both app bodies arrived over Wi-Fi. The test covers the bootloader, shared startup hook and ESP-IDF OTA state transitions. Product portal upload, settings compatibility after fallback and interrupted power remain separate acceptance items.

## Ember runtime recovery

A [dedicated instrumented build](../_tooling/bench/ember-health/README.md) ran on a spare 4 MiB SuperMini C3. Its ELF SHA-256 was 94b7166d146ba18e4ee86c89b733f475ecbdb164a6cddcb773497d33c2d85293. The test used synthetic settings and an offline one-pixel configuration. Keep it out of product acceptance.

| Physical intervention | Observed result |
| --- | --- |
| Advance the maintenance clock to 23:59:59 and 24:00:00 | No premature reset. The renderer kept advancing. |
| Inject one portal activity observation at 24:01:40 | Still rendering at 24:04:39. The next step at 24:04:40 triggered a software restart with hygiene intent. |
| Restore state from RTC | Bass Sun and brightness 37 survived the restart. The persisted defaults remained Shifting Rainbow and 14. |
| Block the main loop while yielding | The actual runtime monitor raised a panic after 60.796 s. Boot reason 4, no hygiene marker, stored settings restored. |
| Block only the renderer | Frames held at 1,266 while the loop kept responding. Panic after 60.797 s. Boot reason 4, no hygiene marker. The next boot reached 1,264 frames in 11.036 s. |

Durations are host serial arrival differences, including USB scheduling. Only the maintenance age was accelerated. The test did not run for a day, freeze the entire scheduler, use a real portal client or stall an active update. After testing, the uninstrumented Ember build returned 15 healthy matching reports with advancing frame counts. This run does not promote a firmware.

## Scheduler and update interruptions

A spare 4 MiB SuperMini C3 ran the [isolated Ember trials](../_tooling/bench/ember-health/README.md#scheduler-and-update-interruptions) using espressif32 6.6.0, native USB, one dim pixel configured, and no microphone. These tests do not certify a field image. Durations below measure the host command to the first diagnostic over USB and include 150 ms of deliberate pre-injection delay.

| Fault | Before | Final physical result |
| --- | --- | --- |
| Suspend all task switching, interrupts enabled | Idle task unregistered. No autonomous recovery before the fixture released it after 12 s. | Idle task registered with an 8 s timeout. Task watchdog reported idle starvation at 8.172 s. Reset reason 6. |
| Mask interrupts on the single core | Interrupt watchdog fired at 0.813 s. | Interrupt watchdog fired at 0.812 s. Reset reason 5. |

Both final runs reported a new boot identity and 1,264 frames after about 11 seconds of uptime. The earlier 60-second progress timer watches yielding stalls. Its callback cannot run during total scheduler starvation. Ember now configures the shared hardware task watchdog for the whole C3 application at monitor startup. It does not change other products or the interrupt watchdog.

### Interrupted Wi-Fi uploads

The instrumented receiver served the production multipart handlers under a temporary path. USB carried commissioning and observations. Wi-Fi carried the image. The original receiver ran from app0. Each interruption verified the erased initial byte and compared a SHA-256 readback of bytes 16 through the written boundary in app1 against the clean binary, both before and after the event. The Arduino updater withholds the header until it finishes.

| Committed bytes of 1,090,528 | Intervention | Observation |
| ---: | --- | --- |
| 4,096 | Close HTTP connection | Update released and frame count advanced without a reboot. |
| 544,768 | Native USB reset with transfer still open | New boot of original receiver. app0 remained selected and the partial prefix matched. |
| 1,085,440 | Native USB reset with transfer still open | Same result with 5,088 bytes remaining. |
| 1,090,528 | Retry from zero including a 5 s pause after the first 32 KiB | HTTP 200. Clean candidate progressed through 34 s of uptime and booted again with the same ELF digest after a second reset. |

Earlier attempts included a host observation timeout and unsuccessful full transfers with no successful HTTP reply. The previous library receive timeout was 3 s. We extended only C3 uploads to 20 s, retained the 30 s inactivity guard and allowed longer host observation. The final pass demonstrates recovery with the revised settings. It cannot identify the cause of each prior failure. USB power stayed connected. These are resets between verified sector writes, not tests of a power collapse during flash programming, selector corruption or a permanently failed CPU.

| Image | ELF SHA-256 |
| --- | --- |
| Scheduler baseline | 1aa0360a7fd07651ee6880d19616fca135632d99ebd8a8709b5fc17bcfa937b8 |
| Scheduler fix | fab4d57cb270fa736419f6b7cc153f6fd5f20eaa8d3ec3b6ce2730d6b466016c |
| Final upload receiver | 6fddab510a5cc704ddbdaaba8fd0892be0eba1e7b7c6ee6fa75bb1cd4379c6a9 |
| Clean OTA application | b5d7029c19528add40f6bf2cbf44c884674f1ffffa8ab0c8ef485b299670ef9a |
