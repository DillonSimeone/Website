# WirelessHaptic follower / Simple

Maintained ESP-NOW receiver for the WirelessHaptic leader. Build esp32c3. GPIO 8 drives the onboard status LED. GPIO 0 and GPIO 1 supply forward and reverse PWM to a motor driver. Do not drive a motor directly.

Watch serial at 115200 for Follower (Simple) Ready. If setup fails, check radio initialization and callback registration. If ready but silent, verify the leader channel, packet format and driver power. Check the [shared protocol](../shared/) before changing either end.

Run node _tooling/regression.js from ESP32Codes for packet and replay checks. Build both followers and the leader after shared protocol changes. Validate physical response separately with the intended actuator. See [resource policy](../../../Apotheosis.md).
