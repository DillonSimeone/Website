# Virtual ESP32

A deterministic C++17 host fixture for firmware startup and persistent storage. It runs production C++ with small substitutes for device APIs. No board, firmware binary, serial port or external simulator is required.

## Run

From ESP32Codes with the [host prerequisites](../../uploader/README.md#run-regression-tests) installed, run the following commands.

```powershell
node _tooling/test-modules.js haxel-boot ember-boot ember-audio-boot
node _tooling/test-modules.js nvs-schema haxel-settings haxel-runtime haxel-custom webfastled-settings
node _tooling/regression.js
```

## Add a scenario

1. Use the test-only include paths in _tooling/test-modules.js. Keep the virtual headers out of platformio.ini. Each native case runs in its own process. Add its name to _tooling/affected.js.
2. Include VirtualEsp32.h or the storage Arduino.h adapter. Seed virtualEsp::board.nvs by namespace and key with explicit types. Seed LittleFS.files with synthetic content. Preferences checks handle lifetime, read-only access and key type.
3. Call board.reset(reason) before each boot. It resets time, GPIO, fault flags, locks and the event trace. It preserves NVS and invalidates open Preferences handles. LittleFS is a separate in-memory object that survives a reset. Close files, reset LittleFS.fault and reconstruct application globals explicitly between scenarios. Assign an empty MemoryFS and clear board.nvs to model a fresh device.
4. Inject failMount, failMutex (one-based allocation index), failTask, failNvsOpen or failNvsWrite after reset. Storage faults also cover open, short writes and rename. Use delay to advance a 32-bit clock without waiting. Check recorded events and persisted state after reboot. Unimplemented directory enumeration aborts the test.
5. Include the firmware boot header and stub only the services at its boundaries. Haxel runs its real boot coordinator and Config loader with service callbacks recorded. Ember runs setup logic, settings and brownout handling with substituted compiler, LEDs, radio, audio and task creation. The separate VM and replay suites exercise rendering and processing.

The board records task creation without running tasks. Mutex checks are single-threaded assertions. GPIO levels model software writes. The filesystem model does not format flash, emulate torn sectors or establish power-loss durability. Verify scheduling, watchdog behavior, RF, current draw and physical outputs separately on hardware.

## Power-cut campaigns

Run node _tooling/faults.js from ESP32Codes, or run the full regression suite. Each campaign seeds the same persistent state for every trial. FaultCampaign.h interrupts one storage checkpoint at a time, reboots the simulated device or reloads its store, and compares the recovered fields to the previous or published record. The last trial runs to completion. The test fails on mixed records, missing publication or an empty sweep.

| Writer | Interruption points |
| --- | --- |
| Haxel config and runtime, Ember settings and active record | Open, partial write, completed write, flush, close and publication by rename |
| Haxel custom patterns and WebFastLed settings | Open, each ArduinoJson output chunk, close and publication |
| WirelessHaptic leader | Each Preferences write, starting from legacy data and each selected bank, through the selector update |

To add a case, use virtualEsp::campaign with a unique name, publication checkpoint, seed, save and recovery callbacks. Reset globals and locks as well as the clock. The seed must restore known persistent input. The recovery callback receives whether the new transaction should be visible. Register the fixture in test-modules.js and affected.js, then include its case and expected campaign name in faults.js. Keep the full suite and the focused run aligned.

Simulated interruption is a host exception at a modeled API boundary. An NVS key write and filesystem rename are modeled as atomic. The simulator does not establish sector durability, flash wear, real brownout voltage, concurrent writers or filesystem repair after physical corruption. The existing format-on-mount-failure policy is outside the simulation. Test real recovery only on authorized hardware with backups.

## Accelerated uptime

Run `node _tooling/test-modules.js doorbell-uptime` from ESP32Codes. The full regression and affected DeafDoorbell selections include this fixture. UptimeClock.h supplies a monotonic 64-bit millisecond counter and the corresponding wrapping 32-bit view. Advance between events with advance or advanceTo. Pass the same synthetic instant into the production policy under test. Use a fresh clock for a new boot.

Cover both sides of 2^31 and 2^32 ms boundaries, exact zero, missed polling intervals and repeated wraps. Exercise state that stays idle as well as frequent events. The DeafDoorbell campaign includes a 30-day unpaired interval followed by 370 virtual days of heartbeats and periodic alert bursts. Separate boundary cases cover active alerts, grace periods, motor cadence and packet expiration.

This is event-driven policy testing. It skips elapsed CPU work, task scheduling and actual traffic. For a physical soak, retain per-board reset causes, minimum heap, largest free block, heartbeat gaps and alert delivery times over a real deployment interval. Exercise disconnects and re-pairing. Keep private observations outside the public snapshot.

See [maintained family soak tests](../soak/README.md) for the complete matrix, allocator controls and serial heap analysis.
