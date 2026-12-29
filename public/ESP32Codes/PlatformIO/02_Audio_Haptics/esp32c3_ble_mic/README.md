# ESP32-C3 BLE microphone

Capture analog audio at 32 kHz, average pairs of ADC readings, remove the DC offset and encode 16 kHz mono audio as IMA-ADPCM notifications. Use environment esp32c3 with NimBLE-Arduino. The input uses GPIO 3 and the existing microphone ground output uses GPIO 4.

## Source map

- main.cpp sequences startup, including the ground output before ADC or radio initialization.
- MicCapture.cpp owns ADC DMA, filtering, saturation and producer task startup.
- AdpcmEncoder.h packs 480 samples into each 246-byte packet and preserves predictor state across packets.
- BleStream.cpp owns advertising, subscription state, the packet queue and the notification task.

A complete packet while disconnected resets the encoder state and sequence number. A full queue can still drop packets. Check negotiated MTU and reception on real hardware.

## Testing

The tracked test_capture.wav is the reference input. Live runs of test_ble_mic.py save to .pio/recordings/latest.wav so they cannot overwrite the fixture. That hardware script uses NumPy, Bleak, Windows speech synthesis and the existing local speech bridge configuration.

Run `node _tooling/regression.js` from ESP32Codes to test without a board. See the [replay procedure and resource comparison](../../../_tooling/replay/README.md). The host check starts at PCM and cannot validate ADC or BLE performance.
