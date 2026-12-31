# {{name}}

C3 experiment. This starter sends a synthetic square wave through the shared AudioProcessing envelope. No peripherals or network are required. It claims no GPIOs.

- Build with `pio run -e esp32c3` in this folder. Measure in the uploader before replacing the input. The default resource limits come from _tooling/budgets.json.
- Check USB serial at 115200. Expect level readings every 100 ms, rising and falling on alternating seconds. If silent, check the selected C3, USB data cable, monitor ownership and CDC flags.
- From ESP32Codes run `node _tooling/regression.js --affected PlatformIO/{{name}}/src/Envelope.h`. Keep processing separate from drivers and tests independent of the board.
- Before changing lifecycle, replace this description with the actual purpose, board, wiring, configuration, failure modes, measured costs and physical observations. Register real capabilities in _tooling/uploader/tags.json. No hardware has been verified by the generator.
