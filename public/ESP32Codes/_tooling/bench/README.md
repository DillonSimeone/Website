# Ember Audio on the C3Bench fixture

Use a dedicated SuperMini C3 with a single WS2812 on GPIO 5 and the direct-plug MAX4466 (OUT 3, return 4, VCC 3V3). A phone that vibrates on desktop audio supplies the stimulus. Put it beside the microphone, keep its position fixed and leave the surroundings quiet.

## Commission and run

1. Start with [C3Bench](../../PlatformIO/01_Starters_Tests/C3Bench/README.md) on the board. Run Test-C3Bench.bat in phone mode, or use Device acceptance → Phone vibration. Check the actual LED sequence and save the JSON. Close the serial monitor and batch runner.
2. From ESP32Codes, substitute the verified port in the following command. **This replaces the fixture application and its LittleFS contents.** It checks for a live C3Bench stream on native USB and probes the C3. Use only on a dedicated fixture. It uses the uploader PlatformIO packages, a separate .pio/bench build and the two JSON files in ember-data. It does not edit the normal portal assets or upload a readiness artifact.

```powershell
node _tooling/bench/install-ember.js COM6 --replace-fixture
```

3. In the uploader choose Ember, audio and that port. Under Device acceptance choose **Test Ember response**. The uploader resets the C3 with esptool v5, checks the fresh Ember Audio boot ID and ELF and plays two brief desktop signals. Observe two green pulses on a dim blue pixel, with a return to blue after each pulse. Record only what you saw. The automated test measures the microphone and successful transmissions to the RMT driver. It cannot measure emitted light.
4. Choose **Check readiness** in the same tab. The uploader carries recent evidence in memory. If needed attach the batch runner's C3Bench JSON from the same port, collected within an hour before Ember. A matching port is a pairing aid, not proof of board identity. Download the report before switching ports or refreshing. If evidence expires, rerun the test. Only the exact application ELF can receive Ember response credit. The separate fixture filesystem does not exercise the production portal, saved presets or network. Keep operator checks independent.
5. To restore C3Bench, flash that project through the uploader. To return to normal Ember, flash both the application and normal LittleFS image. An app-only Ember flash can leave the offline configuration active. The installation command intentionally requires C3Bench to be running again before replacing another fixture.

## Measurement contract

The production audio build enables version 1 @EMBER diagnostics only for the offline C3Bench pattern with one pixel, the above pins, analog input, Wi-Fi off, automatic cycling off and the gate disabled. The expression uses mad() to drive green while holding blue constant. The gate is disabled to isolate the microphone, expression VM, pixel packing and RMT path from the slower showcase fade. The test does not validate Bass Sun, Cymatic Cube, long strips or the default gate.

Each line contains uptime in ms, successful writes, cumulative driver errors, audio mean absolute deviation (MAD), and the last transmitted red, green and blue bytes. It carries no raw samples. A 150 ms polling interval keeps logging outside the render task. The driver and MAD samples are near in time, not sample-synchronous.

The runner requires advancing counters, red 0, blue 5, no RMT errors and two separate response windows. At least four of nine samples in each window must clear both the MAD and green thresholds. Background thresholds use the upper quartile to tolerate an isolated knock. A saturated baseline is inconclusive. The gap and final recovery must return below both thresholds. See ember.py and test_ember.py. Use node _tooling/regression.js for simulated coverage with no board or playback.
