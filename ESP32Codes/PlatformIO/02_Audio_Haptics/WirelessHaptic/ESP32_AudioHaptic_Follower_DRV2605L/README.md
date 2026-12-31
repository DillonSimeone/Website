# WirelessHaptic follower / DRV2605L

Maintained ESP-NOW receiver for the WirelessHaptic leader. Build esp32c3. GPIO 8 drives the onboard status LED. Use the board default I2C bus for the DRV2605L. Verify SDA and SCL against the selected board definition. The firmware selects LRA mode and real-time playback. A missing controller halts setup with Could not find DRV2605.

Watch serial at 115200 for Follower (DRV2605L) Ready. If setup fails, check radio initialization and callback registration. If ready but silent, verify the leader channel, packet format and driver power. Check the [shared protocol](../shared/) before changing either end.

Run node _tooling/regression.js from ESP32Codes for packet and replay checks. Build both followers and the leader after shared protocol changes. Validate physical response separately with the intended actuator. See [resource policy](../../../Apotheosis.md).
