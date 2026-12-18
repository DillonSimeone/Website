# Ember

Write patterns in the board’s Wi-Fi portal and preview them on addressable LEDs. Ember compiles expressions to bytecode and renders them in a separate FreeRTOS task. Audio analysis is optional.

## Choose hardware

**FLASH** identifies the chip and chooses the matching build automatically. Probing resets the board. Both **esp32c3** and **c6** accept audio settings from Board Setup. The older **audio** environment remains available from the CLI.

## Configure the installation

**Edit pins & startup** shows GPIO assignments, LED count, brightness and microphone controls. Choose a startup pattern or add more to loop a playlist. FLASH replaces the firmware and LittleFS, including any patterns stored only on the board.

## Connect

Join Ember-XXXX or Ember-Audio-XXXX with password ember123 and open http://192.168.4.1. The portal lets you change patterns, edit code and adjust the installation over Wi-Fi.

## Manual builds

From this folder use pio run -e esp32c3 -t upload, then pio run -e esp32c3 -t uploadfs. Substitute the selected environment in both commands. The legacy upload.bat defaults to the C3 audio build.
