# DeafDoorbell

**A low-latency visual & tactile doorbell alert system for deaf individuals, powered by ESP-NOW on the ESP32-C3.**

When your door chime rings, a microphone-equipped **Leader** ESP32-C3 detects the acoustic signature in ~10ms and broadcasts an ESP-NOW alert to every **Follower** ESP32-C3 in your home—flashing an 8×8 WS2812B LED matrix and buzzing a vibration motor with near-zero delay.

---

## Compatibility and recovery

Use the Leader environment `leader-legacy` for a mixed installation. It sends the open 6-byte alert first and the 19-byte v3 alert second. The standard Leader and OTA environments send v3 only. The current Follower and Repeater receive v3 alerts. Legacy broadcasts have no household ID or delivery acknowledgement.

All roles arm a five-second task watchdog during setup. A stalled loop can trigger a reset. Radio setup retries about every three seconds after failure. A 30-second check verifies channel 1, power saving and the broadcast peer. Ten accumulated radio failures before a successful health check cause a restart. Recovery leaves saved pairing and settings in place. An alert during a restart can be missed.

These checks cannot prove that a silent microphone works or that a receiver heard a broadcast. Test a real chime after deployment. A portal test bypasses the microphone.

### Alert timing and diagnostics

The Leader accepts integer durations from 1,000 to 10,000 ms, including older 1-second settings. On boot it replaces an out-of-range saved duration with 3,000 ms. An invalid portal request returns HTTP 400 before changing settings.

A sustained sound can extend an alert for up to 30 seconds from the first trigger. If less than one second remains in that budget, the Leader lets the existing alert finish. After reaching the extension limit, it pauses microphone triggers for one second and then listens for a fresh trigger even if the sound continues. Manual tests start a new alert.

The diagnostic log records `DURATION_RESET` for a repaired setting, `COOLDOWN_RESET` for an invalid live timer and `ALERT_LIMIT` when extensions stop. CSV exports append the configured duration and rejected value in milliseconds. The original `Duration_Ms` measures the acoustic event. The remaining cooldown includes any rearm pause.

### Bench verification

1. Use a legacy and a paired v3 Follower together with the legacy Leader. Check one response per ring, repeated rings after cooldown, party mode and relay coverage. Trigger a ring during pairing confirmation.
2. On a test build, stall each loop for longer than five seconds. Check the reset reason over serial, saved settings, motor shutdown and the next physical ring.
3. Interrupt a browser upload partway through, retry it and check that the previous firmware remains usable after an aborted upload. Test a successful slow upload with continuous progress.
4. Run repeated rings with the portal open and with USB serial disconnected. Track missed rings, unexpected resets and idle motor state over a long soak.

## Hardware & Wiring

### Leader (mounted next to the door chime)

| Component          | ESP32-C3 GPIO | Notes                              |
|--------------------|---------------|------------------------------------|
| MAX4466 `OUT`      | `GPIO 3`      | Analog ADC input (`ADC1_CH3`)      |
| MAX4466 `GND`      | `GPIO 4`      | Soft ground (driven `LOW`) or `GND`|
| MAX4466 `VCC`      | `3.3V`        | Clean 3.3V supply                  |
| Onboard Status LED | `GPIO 8`      | Live audio level / alert indicator |

### Follower (placed anywhere in your home)

| Component          | ESP32-C3 GPIO | Notes                              |
|--------------------|---------------|------------------------------------|
| WS2812B `DIN`      | `GPIO 5`      | 8×8 LED matrix (64 LEDs default)   |
| Vibration Motor    | `GPIO 3`      | Via transistor/MOSFET to GND       |
| Onboard Status LED | `GPIO 8`      | Heartbeat / alert indicator        |
| Boot Button        | `GPIO 9`      | Hold 3s to reset pairing           |

---

## Project Architecture

```text
DeafDoorbell/
├── shared/
│   └── DoorbellProtocol.h       # Single source of truth for ESP-NOW packet structs
├── Leader/
│   ├── platformio.ini           # Builds with -I../shared
│   ├── compile_bin.bat          # Compiles Leader/firmware.bin for Web OTA
│   ├── upload.bat               # USB-C build, flash & monitor
│   └── src/
│       ├── main.cpp             # High-level setup() and loop() orchestrator
│       ├── Config.h             # Pins, constants, NVS settings & paired peers
│       ├── AudioEngine.h        # Single-pass MAX4466 ADC + IIR DC blocker + 3-chunk leaky debounce
│       ├── EspNowManager.h      # Zero-stall broadcast bursts & pairing state machine
│       ├── TelemetryLog.h       # 24h audio buckets, trigger history & ESP-NOW sniffer logs
│       ├── WebPortal.h          # Batched zero-heap HTTP handlers & OTA endpoints
│       ├── PortalHtml.h         # Studio control portal UI
│       ├── LogHtml.h            # Live audio & telemetry dashboard UI
│       └── UpdateHtml.h         # Web OTA upload UI (/update)
└── Follower/
    ├── platformio.ini           # Builds with -I../shared & FastLED
    ├── compile_bin.bat          # Compiles Follower/firmware.bin
    ├── upload.bat               # USB-C build, flash & monitor
    └── src/
        ├── main.cpp             # Non-blocking ESP-NOW RX, mesh relay & state loop
        ├── FollowerConfig.h     # Pins, NVS storage & anti-storm deduplication cache
        └── Animations.h         # Phase-aligned 60 FPS FastLED matrix patterns
```

---

## Low-Latency Engineering on ESP32-C3

1. **Modem Sleep Disabled (`WIFI_PS_NONE`):** Both Leader and Follower disable ESP32-C3 Wi-Fi power saving so Follower radios stay continuously awake on Channel 1 (~1ms RX wake time instead of 50–150ms DTIM lag).
2. **Single-Pass ADC + 3-Chunk (~9.6ms) Leaky Debounce:** The Leader filters DC offset inline during the 64-sample (`~3.2ms`) ADC window and triggers after 3 chunks (`~9.6ms`), tolerating up to 1 brief acoustic dip while rejecting `<6ms` pops/clicks.
3. **Pure Broadcast Alert Bursts:** Alerts are transmitted as a 4-packet broadcast burst (`FF:FF:FF:FF:FF:FF` spaced 12ms apart) so offline Followers never stall the ESP32-C3 Wi-Fi TX queue with 802.11 unicast MAC ACK retries.
4. **0ms Haptic + Immediate Frame 0 LED Render:** Followers assert `MOTOR_PIN` immediately inside `onDataRecv()` and render Frame 0 on the very next `loop()` tick with phase-aligned patterns that start at 100% peak brightness.
5. **Mid-Trigger Network Gate & Batched HTTP:** If chunk 1 of a chime crosses the threshold, HTTP processing is deferred for 6.4ms until the 3-chunk verification finishes and Packet 1 is on the air.

The manual downloads [DoorbellProtocol.h](shared/DoorbellProtocol.h) directly from shared/. Serve web/ and shared/ as siblings. Replace old direct links to web/DoorbellProtocol.h. Both firmware roles include shared/DoorbellDebug.h after selecting their own debug policy. The leader embeds OtaUploadForm in its own update page.

## Timing after long idle periods

A short deadline checked with a signed 32-bit difference becomes ambiguous after about 24.86 days without polling. A follower waiting to pair can skip heartbeat checks for that long. A 32-bit millisecond clock also wraps every 49.71 days, so old duplicate entries or a recently ended show can look current again. Timestamp zero is a valid reading at boot and rollover.

The follower now uses monotonic 64-bit milliseconds for heartbeats, duplicate expiration, the 200 ms continuation window and the repeater LED deadline. Alert and motor elapsed times remain bounded unsigned 32-bit differences. The wire protocol is unchanged.

Run `node _tooling/test-modules.js doorbell-uptime` from ESP32Codes. This exercises production timing functions with virtual time. A prior field failure around day 30 has no confirmed root cause. The current campaign does not measure real packet loss, memory fragmentation, oscillator drift or watchdog behavior.

C3 comparison against the previous versions showed +206 flash bytes and +104 static RAM bytes for the normal follower and +186 flash bytes and +104 static RAM bytes for the repeater. All five C3 environments passed budget checks. Check re-pairing, duplicate suppression, short repeat alerts and both outputs on actual devices before release.
