# WirelessHaptic protocol

The leader and both followers exchange one 18-byte ESP-NOW packet. This header owns the byte layout and has no hardware or transport initialization.

The six ASCII bytes HAPTIC precede bass, mid, treble and transient commands. Each command stores mode, intensity and DRV2605L effect in that order. The simple follower ignores the effect. Keep any incompatible future revision separately identifiable so existing nodes can coexist.

Each consumer includes HapticProtocol.h via -I../shared. Static assertions reject size or prefix-length drift. Build all three esp32c3 environments after changes. Confirm known packets and rejection of unrelated or truncated frames on the bench before promotion.

## C3 comparison

Reference revision 0974ff9d, environment esp32c3, board esp32-c3-devkitm-1. Both followers resolved Espressif 32 6.10.0 and the leader used 6.6.0. All figures are bytes from PlatformIO release builds. The application partition limit was 1310720 bytes and static RAM limit was 327680 bytes.

| Node | Reference flash | Candidate flash | Static RAM in both |
| --- | ---: | ---: | ---: |
| Leader | 865634 | 865642 | 41700 |
| Simple | 712962 | 712964 | 37660 |
| DRV2605L | 731582 | 731584 | 37892 |

From this directory compile protocol_test.cpp with a C++11 host compiler and run the executable. The fixture verifies channel order, valid round trip, null input, short frames, unrelated traffic and preservation of the last valid command. It passed with g++ and all three C3 targets compiled. No physical device, latency, heap or motor output measurements were performed.

## Link loss

FollowerLink.h timestamps valid frames with 64-bit monotonic milliseconds at reception. The locked inbox copies the timestamp and packet together. The normal 8 ms stream can skip short gaps. At 500 ms without a fresh packet both followers clear the envelope, return mode zero and cancel further pattern triggers. A fresh packet restores normal control. The leader uses the same time width for transient expiry. Wire size stays 18 bytes. Static RAM rose 16 bytes per follower and 24 on the leader. Run `node _tooling/test-modules.js soak-radio` and the full replay. Verify physical stop latency and restart separately.
