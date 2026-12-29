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
