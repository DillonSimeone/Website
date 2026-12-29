# C3 shared module comparison

Resource counts are bytes reported by PlatformIO release builds. Each reference was captured immediately before this round of extractions, including the earlier I2S and peer-registration changes. The comparison runner checked board, environment, platform, resolved package lists and memory limits. These are whole-application deltas, including contract and error-handling changes.

| Environment | Flash before | Flash after | Change | Static RAM before | Static RAM after | Change |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| INMP411 hardcoded | 265766 | 265790 | 24 | 13964 | 13964 | 0 |
| AudioHaptic Leader | 865746 | 865782 | 36 | 41668 | 41668 | 0 |
| Follower Simple | 712964 | 713134 | 170 | 37660 | 37668 | 8 |
| Follower DRV2605L | 731584 | 731780 | 196 | 37892 | 37908 | 16 |
| BLE microphone | 519044 | 519044 | 0 | 23588 | 23588 | 0 |
| Ember esp32c3 | 1009990 | 1010076 | 86 | 59172 | 59172 | 0 |
| Haxel c3WIFI | 1599770 | 1600818 | 1048 | 71268 | 71268 | 0 |
| Haxel c3BLU | 1193514 | 1193538 | 24 | 51700 | 51700 | 0 |

All eight profiles used esp32-c3-devkitm-1. The diagnostic, microphone, leader and Ember used Espressif 32 6.6.0. Both followers used 6.10.0. Haxel used pioarduino platform 61.4.0 with Arduino 4.0.0 and the independent c3WIFI and c3BLU source filters.

The receiver cost includes a synchronized packet snapshot. The microphone and leader now respect partial reads. Ember consumes generated settings limits. Haxel includes generated LED defaults and bounds, shared audio processing and only the transport selected for the build.

The initial comparisons used PlatformIO Core 6.2.0.post1. Haxel used PLATFORMIO_OFFLINE=1 during those runs to skip the failing Python dependency update. After repairing the shared environment and installing pioarduino 6.2.2, both Haxel targets and the hardcoded diagnostic repeated the candidate sizes without the offline setting. Ember LittleFS also built successfully.

## Repeating the checks

Use the uploader benchmark panel to save a reference before a change and remeasure afterward. The CLI equivalent is documented in _tooling/uploader/README.md. Use matching toolchains and compare the same board variant. Run node _tooling/test-modules.js from ESP32Codes for the host fixtures.

No boot, radio delivery, motor response, audio latency, heap or stack measurements are implied by these numbers. Test those on a SuperMini C3 before hardware promotion.
