# Native USB restart and Wi-Fi rollback trials

Use only an explicitly authorized spare C3 with safe loads. Both installations replace the application, bootloader, OTA initializer and partition table. Keep all build products and diagnostic logs under the corresponding .pio directory. Never use the production OTA endpoint or a user's installed product for deliberate faults.

Use the shared uploader PlatformIO packages and confirm the selected USB port is the intended C3 with esptool flash-id. Run the following from ESP32Codes.

```powershell
$env:PLATFORMIO_CORE_DIR = 'F:\.platformio'
$env:PLATFORMIO_PACKAGES_DIR = 'F:\.platformio\uploader\packages\espressif32'
$env:PYTHONUTF8 = '1'
pio run -d _tooling/bench/restart -e esp32c3-usb
pio run -d _tooling/bench/rollback -e esp32c3 -e esp32c3-trial
```

## Rejuvenation

From _tooling/bench/restart install esp32c3-usb by native USB with the standard PlatformIO boot images. Immediately run `python usb_monitor.py <port>` and then `node verify.js .pio/usb-trial.log`. The verified installation used esptool 5 with --before usb-reset --after watchdog-reset, bootloader.bin at 0, partitions.bin at 0x8000, the selected Arduino SDK boot_app0.bin at 0xe000 and firmware.bin at 0x10000. Use the same procedure for the healthy rollback installer below. Do not start a second monitor.

USB mode leaves GPIO 5 alone and extends the accelerated age to 6.5 seconds. Require a power-on report followed by 20 unique intentional software boots, at least three advancing reports per boot and matching ELF digest throughout. Compare against the app descriptor in firmware.bin. The device checks the retained pattern, brightness and cycle on each restart. A missed report or expired capture is inconclusive. Ordinary UART and Jumperless profiles are separate.

## Automatic fallback

From _tooling/bench/rollback install only the healthy esp32c3 build via USB. Keep the standard boot_app0.bin. Set BENCH_SSID and BENCH_PASS in the runner process environment from an authorized private source. Never put values in arguments, files, reports or command history. Use an isolated trusted network reachable from the PC. Run `python trial.py <port> --lan` promptly. Credentials and the expected image digest travel over USB. Wi-Fi persistence is disabled. No LAN service starts before USB commissioning. The one-shot receiver accepts a single TCP connection on 35187 and only selects an image with the USB-provided length and SHA-256. It is a bench protocol without TLS. The optional USB-only transport omits --lan and cannot establish radio evidence.

1. USB installation starts app0 with undefined OTA state. Send the known healthy image to app1 over Wi-Fi. Let the production C3Startup hook and StartupHealth policy mark it valid after 30 seconds of progress.
2. Transfer esp32c3-trial to app0 over Wi-Fi. Verify the distinct ELF digest, pending state and available valid fallback. The test resets after five seconds without confirming or explicitly invalidating the image. Maintain the USB connection throughout the run.
3. Require app1 VALID, app0 ABORTED and the identical healthy digest. The runner compares both local binaries. Missing events fail the run. Reinstall the standard healthy USB image before repeating. Do not register the already running app0 again. Re-registering it during setup caused conflicting selection records in the initial trial.

After success, the healthy test application waits on USB with the radio off. It remains a fixture until another authorized flash. See [physical evidence](../../../PlatformIO/Recovery.md#physical-c3-bench-evidence).
