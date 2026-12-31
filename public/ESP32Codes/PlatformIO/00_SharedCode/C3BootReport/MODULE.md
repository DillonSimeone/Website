# C3BootReport

Publishes bounded startup diagnostics from the Arduino foreground loop on ESP32-C3. The uploader checks build identity, reset cause and application progress without sending application commands.

## Contract

Include `C3BootReport.h` and guard use with `CONFIG_IDF_TARGET_ESP32C3`. Initialize Serial at 115200 and call `c3Boot::due(millis())` in loop. When due, call `report(variant, uptimeMs, progress, status)` with the same time. Use a cumulative unsigned 32-bit counter owned by the relevant worker and publish a safe snapshot to loop.

```text
@C3BOOT 1 <variant> <elf-sha256> <boot-id> <reset-reason> <uptime-ms> <progress> <status> [HYGIENE_REBOOT]
```

Each line has a leading and trailing LF, a 64-digit lowercase hex application ELF digest, an eight-digit lowercase hex random boot ID and decimal ESP-IDF reset reason, uptime and progress. Status is one of `ok`, `boot-failed`, `engine-fault` or `brownout-lockout`. Keep variant and status short constant tokens from the uploader allowlist. Version wire changes. Never transmit names, credentials, MACs or setup data.

## Consumers and limits

- C3Bench esp32c3 reports ADC window count as bench. Physical tests separately assess signal quality.
- Haxel c3WIFI and c3BLU report completed engine ticks as haxel-wifi and haxel-ble.
- Ember esp32c3 and audio report completed render iterations as ember and ember-audio.
- DeafDoorbell leader, follower and repeater report service cycles. The restart bench reports test cycles.
- An optional HYGIENE_REBOOT suffix requires reset cause 3 and a consumed [RTC handoff](../Rejuvenation/MODULE.md). Preserve the normal status and reject faults or extra resets during an ordinary acceptance capture.
- WirelessHaptic ESP32_AudioHaptic_Leader esp32c3 reports packets accepted for transmission as wireless-leader.

At most one report per second through uptime 40000 ms. Two local formatting buffers total 265 bytes. No heap allocation by the reporter or filesystem work. The serial driver can delay a write, so never call from a real-time task, interrupt, renderer or callback. Missing Serial and oversized records skip emission. Truncation, missing reports and unavailable identity cannot pass acceptance. The boot ID is for distinguishing restarts only.

## Verification

Run `node _tooling/test-modules.js boot-report` from ESP32Codes for the C++ emitter to JS parser test, then `node _tooling/regression.js`. Rebuild all affected C3 environments after shared changes. See [device acceptance](../../../_tooling/uploader/README.md#device-acceptance) for physical checks.

In an APOTHEOSIS_FIELD build the diagnostic report is compiled out. Keep product health checks independent of the serial connection and use a diagnostic image for serial acceptance.
