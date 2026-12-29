# EspNowReceive

Adapt ESP-IDF 4 and 5+ receive callbacks to a source address, payload and length. Optionally publish complete validated state packets to a reader task.

## Interface

Call listen with a function template argument after esp_now_init. It returns the ESP-IDF callback registration result. The SDK provides one callback slot. Keep the handler short and copy any data needed beyond its return. Invalid source, null payload or nonpositive length is ignored.

Latest holds one zero-initialized packet. A successful decoder writes a temporary packet before the critical section. The reader copies a consistent snapshot under the same lock. Rejected packets leave the previous state intact. A later update replaces unread state, so event streams should use their own queues.

## Consumers and verification

WirelessHaptic followers use Latest with the existing 18-byte family decoder. Haxel Wi-Fi forwards the source address and bytes directly to its mesh receiver. Haxel BLE excludes this code.

Compile _tooling/tests/esp-now/receive.cpp with its directory on the include path, C++11, thread support and TEST_IDF set to 4 and then 5. The host mocks exercise both callback shapes, malformed packets and concurrent reads. The host mutex cannot validate FreeRTOS timing. See the [C3 comparison](../C3-comparison.md) for static costs. Check radio delivery and actuator response on hardware.
