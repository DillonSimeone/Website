# I2sAudioInput

Start an ESP32 standard I2S receive driver with 32-bit slots. The application supplies a typed configuration and keeps ownership of read timing and signal processing.

## Interface

Include I2sAudioInput.h. Pass port, clock GPIO, word-select GPIO, data input GPIO, sample rate in Hz, DMA buffer count, samples per buffer and channel format to i2sAudioInput::begin via Config. Call once during setup. The driver uses master RX and level 1 interrupts. The function returns the ESP-IDF error and releases a newly installed driver if pin setup fails. Read only after ESP_OK. Uninstall the driver when releasing the port.

## C3 release builds

Both consumers use the left channel at 16000 Hz. The hardcoded INMP411sanitytest uses 8 buffers of 64 samples. WirelessHaptic leader uses 2 buffers of 128 samples. Neither application changes its read size or DSP algorithm.

| Consumer | Flash before | Flash after | Static RAM before | Static RAM after |
| --- | ---: | ---: | ---: | ---: |
| hardcoded | 265680 | 265766 | 13964 | 13964 |
| WirelessHaptic leader | 865642 | 865746 | 41700 | 41668 |

Bytes measured under esp32c3 with Espressif 32 6.6.0, Arduino 2.0.14 and GCC 8.4.0. The leader also adopted EspNowPeer, so its delta is combined. These figures include the setup failure guard. DMA heap and timing remain unmeasured.

Rebuild all indexed consumers after changes. On hardware check known microphone input, sample alignment, DMA overruns, leader portal responsiveness and startup failure behavior.


The 8 kHz left-channel callers hapticsSoundReactive, DeafClock and Mircocontroller2PCB2025Winter use four DMA buffers of 1024 and InputBlock.h. Call readBlock on an initialized 32-bit input, passing a fixed array and a timeout in ticks. A failed read, oversize count or partial slot returns zero. Callers decide how to handle inactivity. See the later measurements in ../../Overlap.md. Run node _tooling/test-modules.js i2s-failures.
