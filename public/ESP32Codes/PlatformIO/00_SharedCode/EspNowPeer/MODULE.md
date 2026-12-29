# EspNowPeer

Register a six-byte unicast or broadcast address on the station interface. This module handles only unencrypted peer registration and returns the ESP-IDF result to its caller.

## Interface

Include EspNowPeer.h after enabling the station interface in the project build. Initialize ESP-NOW at runtime before calling espNowPeer::addStationPeer(address, channel). The optional channel defaults to zero, following the active station channel. The peer record is zero-initialized and allocated on the stack. An existing peer or failed registration is reported through the underlying API. The caller owns retry policy, packet layout, callbacks and radio lifecycle.

## C3 release builds

| Consumer | Flash before | Flash after | Static RAM before | Static RAM after |
| --- | ---: | ---: | ---: | ---: |
| ESP32NOW Sender | 696696 | 696704 | 37428 | 37428 |
| ESP32NOW Sender_DOITESP32 | 696696 | 696704 | 37428 | 37428 |
| WirelessHaptic leader | 865642 | 865746 | 41700 | 41668 |

Bytes measured under esp32c3 with Espressif 32 6.6.0, Arduino 2.0.14 and GCC 8.4.0. The leader also adopted I2sAudioInput, so its delta is combined. The sender variants retain separate build locations.

Rebuild all three consumers after changes. Check actual unicast and broadcast delivery, peer errors and station channel behavior on hardware. These have not been measured.
