# Ember

Ember runs patterns on addressable LEDs. Write expressions in the Wi-Fi portal, try them live, and save them on the ESP32. A microphone adds FFT bands, volume and beat detection. You can also [try the simulator](../../../Projects/Ember/index.html#simulator) without a board.

Open the [Web Uploader](../../../_tooling/uploader/start-uploader.bat), choose **Ember**, then **Board setup**. Review the GPIO assignments above the flash button. **Edit pins & startup** opens the wiring diagram, audio toggle and pattern queue.

- **Stack-based bytecode VM** — patterns compile once, run thousands of times per second.
- **New builtins** — `time()`, `wave()`, `triangle()`, `square()`, `perlin1D()`, `perlin2D()`.
- **FreeRTOS-isolated render task** — the web server cannot stutter the LEDs.
- **Single-file dashboard** — code editor with syntax highlighting, live JS preview, pattern library.

See [`ARCHITECTURE.md`](ARCHITECTURE.md) for the design rationale and benchmark numbers.

## Layout

```
ARCHITECTURE.md      Why the new VM looks the way it does
DEMO_PATTERNS.json   28 showcase patterns
firmware/            Flash to C3 or C6 using the selected environment with `pio run -t upload` then `-t uploadfs`
web_ui/              Canonical UI source (also lives in firmware/data/)
```

## Manual C3 build and flash

```sh
cd firmware
pio run -e audio -t upload      # or -e esp32c3 for standard build
pio run -e audio -t uploadfs    # flash the LittleFS image (UI + demo patterns)
```

The device defaults to a unique per-chip SoftAP (`Ember-XXXX` or `Ember-Audio-XXXX`, password **`ember123`**, portal `http://192.168.4.1`). Standard `esp32c3` builds can also join home Wi-Fi via the Settings tab.

## Build targets

- **esp32c3** runs the standard portal on an ESP32-C3.
- **audio** runs the C3 access-point build with analog audio and gating enabled by default.
- **c6** runs the standard portal on an ESP32-C6. It supports two additional mirrored outputs.

The uploader shows the pins for the selected target. Select **Audio reactive** there to enable a mic on any Ember build. The optional [cube example](CUBE.md) uses the same pattern engine.

## Pattern language quick reference

```js
// Built-in variables: i, index, n, pixelCount, t, time, gate, fade, PI, TAU
h = i/n + time(8);     // hue drifts across the strip; cycles every 8s
hsv(h, 1, 1);          // set the pixel
```

| Function          | Effect |
|-------------------|--------|
| `time(s)`         | sawtooth 0→1 every `s` seconds |
| `wave(v)`         | 0→1 sine of `v` cycles |
| `triangle(v)`     | 0→1→0 triangle of `v` cycles |
| `square(v, duty)` | square wave, `duty` defaults to 0.5 |
| `perlin1D(x)`     | smooth organic noise, 0→1 |
| `perlin2D(x, y)`  | 2D noise |
| `hash(x)`         | stable pseudo-random per `x` |
