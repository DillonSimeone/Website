# C3Bench

Reusable ESP32-C3 SuperMini fixture for one WS2812 and one analog MAX4466. This diagnostic firmware replaces the application on a dedicated board. Motors and other loads are outside this profile.

## Hardware and operation

- One addressable RGB pixel with DIN on GPIO 5, a suitable supply and common ground.
- Direct-plug MAX4466 with OUT on GPIO 3, GND on GPIO 4 and VCC on 3V3. This firmware drives GPIO 4 low as an open-drain return before the 900 ms settling interval. Reserve GPIO 4 exclusively for the microphone return. Keep the WS2812 on real ground. Check labels and wiring with power disconnected.
- Use a data cable and native Espressif USB. In the uploader select C3Bench, esp32c3 and the exact port. Flash once when commissioning a dedicated fixture. Reuse it without flashing between runs.
- On startup the pixel goes dark. USB serial at 115200 produces a measurement about every 205 ms. Boot progress is available for the first 40 seconds. No Wi-Fi, network configuration, filesystem or stored preferences are needed.
- Use **Device acceptance** or [Test-C3Bench.bat](../../../Test-C3Bench.bat) after closing other monitors. Choose the explicit port. The batch file uses PlatformIO Python or a Python installation with pyserial. It never flashes. Reports go to this project's ignored .pio/bench directory. Exit codes are 0 for pass, 1 for failure, 2 for incomplete evidence and 3 for interruption.

## Test procedure

1. Watch for red, green, blue, white and off in order. Each lit step lasts about 1.23 seconds at low brightness. The firmware advances autonomously through off if the host disappears. Answer Y only if the visible sequence is correct. A command log alone leaves the visual check pending.
2. Keep quiet for the baseline. Press Enter for the guided voice test and speak or hum for both prompts. Alternatively, choose P with a phone that vibrates on desktop sound placed next to the microphone. This checks vibration coupling and can be too quiet to measure. T needs a speaker and checks the tone frequencies. Both P and T send two two-second signals to the Windows default playback device without changing system volume. Choose I to inspect without audio.
3. Check the report. A fully clipped input, flat signal or poor sampling timing stops the stimulus test. A high rail at 4095 or low rail at 0 calls for checking power, ground, OUT, pin assignment and DC bias. A louder sound cannot fix a pinned ADC. Reduce gain if loud sounds clip. For weak phone response try the voice test before changing gain.
4. If no records appear, confirm C3Bench is running, close other readers and tap RESET. Some C3s stay in the ROM loader after an RTS reset. The uploader C3Bench reset test uses esptool v5's watchdog reset after the chip probe on this profile. Recheck the port after a reconnect.

## Evidence and limits

Each window contains 800 twelve-bit ADC samples at nominal 4 kHz. The firmware sends extrema, clipping and late counts, AC RMS and two Goertzel amplitudes in ADC counts, never raw audio. The runner requires two elevated windows per stimulus and a return toward baseline. Speaker mode also requires the expected frequency to dominate the other bin. Voice and vibration use level only. These are functional checks, not calibrated sound pressure or optical measurements.

The only serial command is BENCHLED followed by LF. The runner first requires advancing version 1 @C3BENCH records from the selected native USB port. The fixture reports the commanded color. No photodetector or other electrical feedback is attached. The separate @C3BOOT record proves firmware activity only.

Run `node _tooling/regression.js` from ESP32Codes. See [bench tests](../../../_tooling/bench) for synthetic ADC and response cases. The direct-plug SuperMini C3 build used 249504 flash bytes and 14076 static RAM bytes under the default uploader budget. The operator confirmed the pixel sequence. Without the GPIO 4 return every ADC reading was 4095. With the return enabled, the first window still clipped at 350 ms. At 900 ms the first 800 samples ranged from 2143 to 2269 with zero clips. A separate phone-mode run passed with median RMS counts of 26.63 at baseline, 155.20 and 85.99 during the two pulses, and 25.30 after recovery. Both pulses cleared the 53.26 threshold in all nine scored windows. No samples clipped. The earlier visual confirmation stays with its original run.
