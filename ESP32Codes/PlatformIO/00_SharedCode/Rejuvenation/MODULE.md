# Rejuvenation

Arms an intentional ESP32-C3 software restart on age or heap pressure. Applications supply activity gates and a small RTC snapshot.

## Contract

Include Arduino.h before Rejuvenation.h and make C3BootReport available to the build. Keep one file-scope, uninitialized RTC_NOINIT_ATTR Record per controller. Use a unique product and schema tag. Bump it when the layout or values change. Select plain value types with no pointers, ownership or constructors in retained storage. Keep payloads at most 512 bytes. Record adds eight bytes for integrity and intent.

Call begin once during startup, before restoring live state. A valid handoff requires ESP_RST_SW, a marker and a checksum covering the tag and snapshot. Consume once, even on mismatch. Only an accepted handoff sets C3BootReport's HYGIENE_REBOOT flag. RTC_NOINIT_ATTR keeps the record out of initialized startup data. A brownout, watchdog, power loss, missing RTC retention or incompatible record must use normal cold boot. The checksum detects accidental corruption and is not an authentication mechanism.

Call ready from a single foreground owner. Time comes from the monotonic ESP timer. The default gate waits ten minutes after startup, then arms at seven days or below 24576 bytes of largest allocatable heap. Busy observations postpone restart until 180 seconds of quiet. One-second heap polling coalesces intervening activity. After a successful handoff low heap cannot rearm until a sample reaches 28 KiB. Age remains eligible. A persistently busy device can defer indefinitely. Snapshot immediately before restart. Never call esp_restart from a motor, radio, web or audio callback.

## Consumers

- Ember C3 and audio override age to 24 hours. They wait for clean storage, no OTA or pending reboot, no brownout lockout, no connected WebSocket or portal AP station, no observed HTTP request and quiet microphone input. Restore brightness and either an exact built-in pattern or a custom name and source under 64 and 384 bytes respectively. Larger custom programs defer the reboot. Normal flash persistence remains responsible for durable edits. A runtime stall uses a separate fault path.
- Haxel c3WIFI and c3BLU wait for idle, switched-off output, no pending configuration or runtime save, no remote or sampled local audio activity and no connected transport. Wi-Fi checks HTTP, WebSockets, AP and Update. BLE checks connection state. Restore RuntimeSnapshot fields without another startup dirty mark. Do not resume an energized motor or clear a latched fault through hygiene.
- DeafDoorbell C3 leader, legacy and OTA wait for quiet audio, no active alert, pairing, pending persistence or portal activity. Preserve the next sequence progression. The follower and repeater wait until paired with no alert, pairing, button or relay work. They reload persistent pairing normally. Their age threshold is staggered by one hour. A listener is briefly unavailable during any restart. Staggering cannot guarantee delivery, especially for heap-triggered maintenance. Verify with redundant coverage before deployment.

Activity checks sample application state. They cannot exclude a new packet arriving during shutdown. Animation phase, pending transfers, connections, rolling telemetry, and wall-clock continuity are not restored. No NVS or filesystem write belongs to the controller. Normal startup and application persistence can still write flash.

## Verification

Run `node _tooling/test-modules.js rejuvenation boot-report` and `node _tooling/regression.js`. The host campaign covers threshold edges, busy deferral, persistent pressure and 1000 valid and corrupted handoffs. It cannot establish physical RTC retention. For the dedicated 20-reset bench see [Jumperless](../../../_tooling/jumperless/README.md). Keep the physical bench separate from product builds.

C3 deltas against the working tree before this change at base 87575e3e, with identical package sets per environment. All passed resource budgets. RTC storage is separate from the PlatformIO static RAM delta.

| Profile | Flash increase (B) | Static RAM increase (B) |
| --- | ---: | ---: |
| Ember esp32c3 / audio | 1788 / 1800 | 40 / 40 |
| Haxel c3WIFI / c3BLU | 1716 / 1464 | 40 / 48 |
| DeafDoorbell leader esp32c3 / esp32c3-ota / leader-legacy | 1448 each | 80 each |
| DeafDoorbell follower esp32c3 / esp32c3-repeater | 1254 / 1262 | 72 / 72 |
| C3Bench and WirelessHaptic leader, report support only | 46 each | 0 each |
