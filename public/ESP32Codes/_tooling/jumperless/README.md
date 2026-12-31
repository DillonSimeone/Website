# Jumperless V5 and SuperMini C3

Use a bare C3 in this orientation only. Pin names are inferred from the [SuperMini pinout](https://www.makerguides.com/wp-content/uploads/2025/04/ESP32-C3-SuperMini-Manual.pdf) and the four identified anchor rows. A different clone can have different wiring.

| Breadboard rows in order | SuperMini connections |
| --- | --- |
| 1 through 8 | 5V, GND, 3V3, GPIO4, GPIO3, GPIO2, GPIO1, GPIO0 |
| 31 through 38 | GPIO5, GPIO6, GPIO7, GPIO8, GPIO9 (BOOT), GPIO10, GPIO20 (RX), GPIO21 (TX) |

## Wire-free restart bench

Tested with [JumperlOS 5.7.11.9](https://github.com/Architeuthis-Flux/JumperlOS/releases/tag/5.7.11.9), pyserial, esptool 5.6.0, Node and PlatformIO. Close serial monitors. Only the V5 connects to USB. Disconnect C3 USB and all other power, peripherals and wires. Keep the bottom rail empty at 0 V. Check orientation by pin labels. The software cannot identify reversed placement or other components.

Both the default 160 MHz and diagnostic 40 MHz images flashed and verified. On the bare C3 with V5 power, both produced BROWNOUT_RST before the first checkpoint. The diagnostic image did not reach its first clock marker. Changing the requested ground/supply duplicates from 4/4 to 2/5 shifted one extra path to supply but still browned out. The fixture was restored to the 4/4 profile. No 20-restart hardware pass has been recorded. Stop until the power setup changes. The runner stops on a detected brownout or a sampled ground offset above 0.25 V. Keep the hardware brownout detector enabled.

Run from ESP32Codes in PowerShell with the uploader package paths. Build into the dedicated directory. Keep the ELF with its three images.

```powershell
python -B _tooling/jumperless/fixture.py inspect
$env:PLATFORMIO_CORE_DIR = 'F:\.platformio'
$env:PLATFORMIO_PACKAGES_DIR = 'F:\.platformio\uploader\packages\espressif32'
$env:PLATFORMIO_BUILD_DIR = Join-Path $PWD '_tooling\bench\restart\.pio\restart'
pio run -d _tooling/bench/restart -e esp32c3
Remove-Item Env:PLATFORMIO_BUILD_DIR
```

**Flash overwrites the C3 bootloader, partition table and application.** Use only a dedicated spare. This runner accepts the tested ESP32-C3 ROM and flash ID 0x164046. It checks the ELF digest in the bench image, waits for the download banner, synchronizes at 57600 baud, requires three fresh flash ID reads and verifies all three images. Allow about four minutes. A separate verify repeats the identity and digest checks without writing. On a stable supply, run can be repeated without flashing.

```powershell
python -B _tooling/jumperless/restart.py flash
python -B _tooling/jumperless/restart.py verify
python -B _tooling/jumperless/restart.py run
```

For the V5 diagnostic profile substitute `-e esp32c3-v5` in the build command and append `--profile esp32c3-v5` to each restart.py invocation. It requests 40 MHz for Arduino and DIO flash mode. The serial markers bracket the original ESP-IDF clock initialization. Earlier boot stages have their own clock settings. This profile has separate build artifacts and the same checkpoint requirements.

Run powers the C3 for 112 seconds with UART receive only. It saves the latest serial transcript in ignored `_tooling/bench/restart/.pio/capture.log`. Require a cold start, 20 distinct intentional software resets, matching firmware, advancing health reports and numbered checkpoints through DONE. The sketch checks the pattern and brightness on each RTC handoff. Replay a capture with `node _tooling/bench/restart/verify.js path/to/capture.log`. The live runner also compares the reported image to the local build.

## Power and serial routing

The host identifies USB interfaces by location, independently of COM ordering. Inspect uses only Raw REPL. Before opening the passthrough UART, the runners check existing nets. They remove the automatic Nano UART pair only when it was added on open. Existing GP7-D2, GP8-D3 and DAC buffer connections are preserved. See [automation](https://docs.jumperless.org/07.5-automation/) and [matrix API](https://docs.jumperless.org/09.5-micropythonAPIreference/).

The original instrumented download probe measured a 0.74 V ground offset and 2.88 V local logic. Routing matters. Programming requests 12 duplicates for ground and 4 for supply, disconnects the VIN probe after the idle check and releases GPIO9 after ROM entry. It uses a 5.0 V setpoint on the bottom rail. The successful flash measured about 0.137 V ground offset and 3.415 V local logic at UART enable. Programming measures logic as ADC2 minus ADC1.

For normal boot, the runner moves ground sensing from ADC1 to ADC4 after the unpowered checks. This frees the direct switch path for the supply. It requests four duplicates per side, verifies both primary power paths use two switches and measures logic as ADC2 minus ADC4. Requested counts can exceed actual routing capacity. On the lab V5, the terminal output from `j.print_paths()` showed only three additional ground routes and two additional supply routes with this layout. The total path counter alone overstates usable paths. These sampled values cannot rule out transient dips or establish headroom for radios and motors.

The V5 checks voltages locally, with a 360-second programming window. A margin failure stops the test. Require RESTORED and a successful command exit. After a lost connection or interrupt, wait for the window to expire and check the actual nets and bottom rail before retrying. Never clear unrelated routes, raise the supply to mask a drop or connect a second source.

### Optional diagnostics

`fixture.py boot` and `fixture.py download` use a different, heavily instrumented RX-only layout for quick supply and ROM checks. They temporarily power the C3 and can show greater voltage drop. A banner alone proves reception. For the alternative `fixture.py observe` only, power the already flashed C3 independently with V5 supply routes removed, wait two seconds for RX routing and tap RESET once. The listener waits 120 seconds and verifies the capture.

## Offline checks

Run `python -B _tooling/jumperless/test_fixture.py` to verify interface selection, rejection of indirect power routes, unknown wiring or external voltage, correct UART direction, brownout detection and cleanup on ADC failure. The desktop regression command separately tests the restart log verifier with synthetic good and broken captures. Neither command opens a hardware port.
