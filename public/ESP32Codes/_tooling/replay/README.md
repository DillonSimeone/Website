# Recorded input replay

Run from ESP32Codes with Node, g++ (or CXX) and the WirelessHaptic leader's PlatformIO dependencies installed. On a new checkout build the leader's esp32c3 environment once to install arduinoFFT. The host runner compiles the same library sources and the firmware's processing headers. It never opens a serial port or sends packets.

```powershell
node _tooling/regression.js
node _tooling/replay.js
```

The first command runs the uploader and WAV tests, the host C++ fixtures, and the recorded replay. Any failed stage returns a nonzero exit code. The second runs replay alone. Use the first before promoting changes to shared processing, a packet format or either of these applications.

## Adding a recording

Use an uncompressed mono 16 kHz PCM16 WAV. Before modifying the firmware, save a new reference outside tracked sources. Keep the WAV unchanged. The BLE microphone's hardware test writes to the ignored path below, so copy a capture you want to retain before running that test again.

```powershell
$recording = "PlatformIO/02_Audio_Haptics/esp32c3_ble_mic/.pio/recordings/latest.wav"
$reference = "$env:TEMP/mic-reference.json"
node _tooling/replay.js $recording $reference --save
node _tooling/replay.js $recording $reference
```

Saving uses exclusive creation and cannot overwrite a reference. Rerun the last command after edits. A changed recording is reported separately from a changed output. When an intentional behavior change is approved, create a new file and review it before replacing a tracked reference.

## Reference and coverage

The checked-in reference uses esp32c3_ble_mic/test_capture.wav, a 112320-sample capture lasting 7.02 seconds. The reference was generated before separating the two main files, using their processing blocks with deterministic time and the installed arduinoFFT 2.0.4 on the host. No extra recording is copied into the reference.

Each run starts two independent processes with fresh state. PCM is expanded to left-aligned signed I2S slots. The leader consumes up to 64 slots at a time using a 128-sample history and the time derived from the sample index. The BLE encoder receives the original PCM. Replay emits a final partial leader frame and discards any incomplete ADPCM packet.

| Scenario | Haptic frames | Active master frames | BLE packets |
| --- | ---: | ---: | ---: |
| Defaults | 1755 | 1754 | 234 |
| Band splitter | 1755 | 1699 | 233 |

The second scenario disables forced forward mode, uses gain 0.12 and exercises a low transient threshold of 1.4 directly in the engine. It suppresses transmission at sample 4800 to check predictor and sequence reset. This is a stress fixture, including a threshold below the portal slider minimum.

Each 100 ms window has separate SHA-256 digests for haptic and BLE output, including frame positions and every packet byte. The first mismatch identifies the stream, scenario and time interval. Use matching compiler and FFT versions when investigating differences. Arithmetic or rounding differences between host platforms may affect packet boundaries.

These checks cover PCM processing, FFT-based decisions, command packing and IMA-ADPCM encoding. They do not measure microphone wiring, analog filtering before PCM, queue timing, RF delivery, actuator response or on-device latency.

## C3 migration measurements

Both reference and candidate used esp32-c3-devkitm-1, Espressif 32 6.6.0 and Arduino 2.0.14. Values are bytes from release builds.

| Project | Flash before | Flash after | Static RAM before | Static RAM after |
| --- | ---: | ---: | ---: | ---: |
| WirelessHaptic leader | 865782 | 864316 | 41668 | 41636 |
| BLE microphone | 519044 | 519246 | 23588 | 23588 |

The leader LittleFS image also built. No hardware was flashed.

## Ember visual replay

Run `node _tooling/replay/visual.js` from ESP32Codes, or use the uploader regression button. This uses the same compiler, WirelessHaptic leader arduinoFFT dependency and PCM recording as the packet replay. It runs in a temporary directory. The two references are independent.

The host expands mono PCM16 into aligned I2S slots at 16 kHz. Each 256-sample block advances analysis and rendering by 16 ms. The last block is zero padded. Gain is 1.5, smoothing is 0.6 and the gate is open. Three independent states render one 8 by 8 face without trails.

| Stream | Comparison point | Lit frames of 439 |
| --- | --- | ---: |
| rgb | Compiled VM expression using bands, VU, beat and peak, packed GRB | 439 |
| cube | Cymatic Cube with host integer blend and scaling, packed GRB | 411 |
| sun | Bass Sun HSV before FastLED conversion, threshold 0 and peak 1000 | 439 |

Packed streams use brightness 255 with the firmware power cap enabled. Sun counts only nonzero value channels as lit. visual-reference.json pins the PCM SHA-256, frame and lit counts and SHA-256 of the lowercase hex pixel triples in successive groups of ten frames. A mismatch identifies the mode and start of the 160 ms window. The original and extracted processing and rendering loops produced identical host bytes for all 1,317 frames. Keep the FFT version, compiler and floating-point settings consistent when investigating byte differences.

For another recording, use `node _tooling/replay/visual.js input.wav new-visual.json --save` once. Creation is exclusive. Omit --save to verify. Do not replace the checked-in reference to silence a mismatch.

## Five-panel Bass Sun probe

Build Ember esp32c3 first to install its pinned FastLED 3.6.0 source. Visual replay also runs 1,200 synthetic snapshots through a separate 320-pixel fixture. The historical Sun reference remains HSV. The probe compiles the installed scalar rainbow routine and portable scaling helpers in a temporary directory. It checks the production frame, packed GRB, brightness and power limits, all five panels, radial symmetry and every bit from the RMT translator during a 96-symbol fill and 48-symbol refills. A deliberate green byte change checks the diagnostic counter.

The probe injects spectral peaks and MAD directly. It skips the physical microphone, ADC timing, Wi-Fi latency and electrical output. See [Ember diagnostics](../../PlatformIO/03_Visuals_Art/Ember/firmware/README.md#five-panel-bass-sun-diagnostics) for a device comparison.

The C3 fixture also checks SPI2 DMA encoding and reset padding. A separate 1,500-frame high-gain probe compares five panels and brightness limits using synthetic snapshots. Neither probe simulates radio contention, analog sampling or the physical LED waveform.
