# BleNotifications

Check notification subscription and ATT payload capacity, then publish through a stack-specific characteristic. No BLE stack, characteristic, queue or connection is created by the helper.

## Interface

subscribed checks the notification bit in a CCCD value. capacity subtracts three ATT header bytes with a zero floor. publish forwards the provided arguments to setValue and invokes notify from the caller's task. It does not acknowledge delivery, retry, split messages or infer the negotiated MTU.

## Consumers and verification

The C3 BLE microphone checks its 246-byte ADPCM packet against the requested MTU of 255. A peer can still negotiate a smaller MTU. Test actual subscription, packet continuity and reconnects on hardware.

Haxel BLE retains JSON serialization, connect checks and config pacing in BleServer. Its Wi-Fi environment excludes BleServer.cpp. Run _tooling/module-test.cpp for host checks of CCCD values, capacity and notification order. See the [C3 comparison](../C3-comparison.md) for measured static costs.
