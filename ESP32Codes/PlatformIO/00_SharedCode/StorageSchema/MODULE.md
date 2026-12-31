# StorageSchema

Check the layout of a persisted JSON object or Preferences namespace before interpreting device settings. Each store chooses its own version.

## Contract

Include StorageSchema.h. The reserved key schemaVersion is an integer in a JSON object and an unsigned byte in Preferences. All current stores use 1. An absent key denotes legacy data. Zero, null, a different version, a floating-point value or a string is invalid. Use a positive version in the range 1 to 255.

- Call storageSchema::accepts<JsonObjectConst>(doc, version) on a successfully parsed document. Decode fields only on success. Emit the marker on the next normal save. Keep the storage envelope separate from live transport payloads.
- Call storageSchema::open(prefs, namespaceName, readOnly, version) instead of begin. A successful caller owns the open handle and calls end as usual. Reads of legacy namespaces remain unstamped. The first writable open adds the marker before field writes. That is safe here because version 1 keeps the existing key names and types.
- A failed open returns false. An incompatible marker or failed stamp closes the handle. Do not retry an incompatible namespace by clearing it. The marker does not make multi-key updates transactional. Missing keys, read failures, physical corruption and partition loss are distinct failure modes.
- For a future incompatible change, add an explicit reader for each supported source version and test it on preserved synthetic input. Commit the converted data before marking it current. Never accept all versions below a numeric maximum by default.

## Consumers

| Consumer | Store |
| --- | --- |
| Haxel | config.json, runtime.json, custom_patterns.json |
| Ember | settings.json and ember_pwr |
| WebFastLed | settings.json |
| WirelessHaptic leader | hp |
| DeafDoorbell leader and follower | doorbell, plus db_peers on the leader |
| LightBaton handle | lightbaton |
| ESP32HapticControl_INMP441 | haptic |
| INMP411sanitytest autoDetect | mic_cfg |
| MAX7219 display | max7219 |
| RobotController | robot-config |
| SignalForwarder | forwarder |

The Haxel custom pattern file accepts a legacy root array and now stores a versioned object with a patterns array. BLE and HTTP still use arrays. Plain pattern source, active name files and UI assets retain their existing formats. The uploader stamps Ember and Haxel board setup JSON. This is independent of GPIO contract and radio protocol versions.

## Cost and verification

The templates allocate no persistent buffers. Each JSON file gains one key and value. Each Preferences namespace uses one NVS entry and checks the marker when opened. See [C3 measurements](../../Modularization.md#virtual-boot-and-versioned-storage) for complete build deltas.

From ESP32Codes run node _tooling/audit.js and inspect consumers.StorageSchema. Run node _tooling/regression.js --affected PlatformIO/00_SharedCode/StorageSchema/src/StorageSchema.h, then the full suite and explicit C3 builds before promotion. On hardware test first boot, existing settings, failed updates, power cycles and a deliberately newer marker on a disposable copy. Older releases that predate this check may overwrite data. Preserve a backup before downgrading.

## Transactional consumers

The WirelessHaptic leader reserves hp/activeBank and two versioned namespaces hp_a and hp_b. Without a selector the original hp keys remain authoritative. An inactive bank is written first. Updating activeBank to 1 or 2 publishes it. Ember stores active code and name in one versioned active.json object and accepts active.wfl plus active_name.txt when the object is absent. The schema marker alone does not provide transactional persistence to other consumers.
