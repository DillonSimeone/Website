# Cymatic Cube example

Open the [Web Uploader](../../../_tooling/uploader/README.md), choose **Ember → Board setup**. Select the board’s USB serial port. Use **FLASH** to replace the app and LittleFS, including any device-only settings or custom patterns. Use **Load setup** to choose an example.

- **5 panels · 320 · MAX4466** uses one C3 chain on GPIO 5 with analog input 3 and soft ground 4. Only use this preset if the mic ground is wired to GPIO 4. The 320-pixel line takes 9.6 ms plus latch time, limiting it to 103 complete frames per second. Shorter lines target 120 FPS.
- **6 panels · 384 · I²S off** uses the following C6 wiring. Enable audio after checking the mic.

| Connection | GPIO |
| --- | --- |
| INMP441 SC / BCLK | 2 |
| WS / LRCLK | 4 |
| SEL / L-R | 5 driven low, left slot |
| DO / data in | 22 |
| WS2812B GRB data | 6, mirrored on 21 and 7 |

Each connector carries the same 384 pixels. Plug one 8×8 panel into any line for a single face, or chain six panels on one line. The brightness default is 255/255 with the firmware power cap enabled. The firmware’s frame limiter sees one image regardless of the number of cables connected.

**Cymatic Cube** adapts [Pixelblaze Cymatic Ripples](../../../pixelblaze/cymatic_ripples.js) to Ember’s eight FFT bands. The strongest rising band launches a ripple with a red-to-violet hue based on its peak frequency (62.5 Hz to 8 kHz at 16 kHz sampling). Volume sets its brightness within the output power cap. The strongest crest wins when waves meet. The [cube map](../../../pixelblaze/cube_64x6_map.js) places every face a half-unit from the center. Rotation, mirroring and serpentine rows preserve radius, so all faces reuse 64 calculated samples. The native pattern command is a complete program, `cymaticCube();`. The board renders it using live audio. The uploader simulates this pattern in Board setup. Click a playlist entry to preview it, or select Cymatic Cube from the matrix tab for solo playback.

Choose **Use Mic In** for a local sound check. The meter shows the estimated input level and the white marker shows your minimum trigger threshold. Desktop gain differs from the board, so verify the setting over serial after flashing. **Volume → brightness** maps louder sounds up to the configured brightness. Turn it off for equal-strength launches. The power cap still applies.

**Audio reactive** in Board Setup switches the mic on or off without losing its pins. With it off, Cymatic Cube uses a slow ambient sequence and the wave count tracks sequenced rings. Other audio patterns receive silence. With it on, only real input drives the rings after a short settling interval. You can also change Mic Source in Ember on the device.

For analog input, raise **Trigger threshold** if room noise triggers waves or lower it for quieter music. Start at 1250 and compare with **mad** in the serial monitor. The adaptive noise floor can raise the effective threshold further.

At 115200 baud, look for the startup GPIO line, audio source 1 (I²S) or 2 (analog), varying **mad** values and increasing **waves** after sharp sounds. **rawADC** only applies to analog microphones. If I²S blocks increase with zero errors and both peaks stay exactly zero, check the soldered mic connections. After 64 all-zero blocks the C6 briefly enables an internal pull-up on DO, reports the result and discards those frames. A change during this test alone does not indicate sound.

A single startup pattern stays selected. Adding more patterns makes an ordered playlist with a shared interval and optional per-pattern overrides. A pattern subsequently saved as active on the device takes precedence at reboot.

C6 uses pioarduino with the 4 MB esp32-c6-devkitm-1 target. The existing upload.bat defaults to C3 audio, so use the Web Uploader or specify c6 explicitly.
