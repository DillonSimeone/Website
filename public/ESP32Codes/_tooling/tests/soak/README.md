# Long uptime and resource checks

Run from ESP32Codes with the [regression prerequisites](../../uploader/README.md#run-regression-tests). Use the uploader's **Run regression tests** for the complete suite. The focused host run is:

```powershell
node _tooling/test-modules.js soak-radio soak-wifi soak-ble soak-heap webfastled webfastled-settings doorbell-uptime
node --test _tooling/heap-trace.test.js _tooling/affected.test.js
```

These tests exercise selected production functions. Only the event clock advances through 400 days. Radio callbacks run synchronously and do not exercise FreeRTOS scheduling, RF, driver memory or power management. A long gap in a callback-driven protocol exercises retention and recovery. It does not simulate a running radio for the whole interval.

| Maintained firmware | Evidence and limits |
| --- | --- |
| WirelessHaptic leader and both followers | Real FFT engine, transient expiry across eight wraps, 499/500 ms boundary for channel 0 and 3, month-long gaps and fresh input. Both outputs share the same command policy. Check motor pins and DRV effects physically. |
| ESP32NOW sender | Sample gate crosses zero. A lost value stays suppressed until another qualifying change. There is no acknowledgement or retry guarantee. |
| Ember | WifiPortalLite sees ten 30-day link losses. Check retry edges at 14999 and 15000 ms and one mDNS and OTA restart per recovery. |
| WebFastLed | StationStartup times out and later succeeds on explicit retry. The device uses AP fallback. The VM sees 10000 distinct variable names across eight wraps and checks that a replacement program cannot read the previous value. |
| HaxelCYDController and ESP32-C3 BLE mic | Real client and mic callbacks see 400 failed attempts then explicit reconnects including one month offline. Check sync, queued stale state, advertising restart and fresh notification subscription. The mic TX task is not scheduled. |
| Haxel | Advance all 1728000000 house ticks, interrupt pattern uploads and restart them. Serialize HTTP and BLE pin state with ArduinoJson, parse valid and truncated replies and check heap restoration. |
| DeafDoorbell leader and follower | [Delayed first pairing, alert deadlines, duplicate frames, motor cadence and heartbeats](../virtual-esp32/README.md#accelerated-uptime). |

## Measuring memory

The host arena models 32 KiB of contiguous storage in 16-byte units. Inject alternating holes, verify that an 8 KiB request fails despite 16 KiB total free, then leave one allocation behind to confirm the detector. The normal run requires zero retained bytes and the whole free block after every request. Only ArduinoJson allocations routed through the arena are counted. String storage, radio queues and actual ESP-IDF allocation overhead are outside it. Host allocation counts and sizes depend on compiler, architecture and library versions.

For physical evidence on any maintained ESP32, add `_tooling/bench/HeapProbe.h` to the include path of a private bench build and include it once. Call `sampleIdleHeap()` from one slow task after warmup at the same idle point after each identical workload. Never log from a radio callback or a pixel loop. Keep the board, firmware, connection state and payload mix fixed. Cycle join, traffic, loss and recovery and sample after queues drain. Capture at least 12 lines with the serial monitor in a private UTF-8 text file, without timestamp prefixes.

```powershell
node _tooling/heap-trace.js path/to/capture.log 1024
```

Each SOAK line carries monotonic milliseconds, free bytes, largest block and minimum free bytes for internal byte-addressable RAM. Split captures at resets. The parser rejects malformed samples, detectable resets and short captures. It compares first and last third medians. Free loss above the byte tolerance suggests retention. Extra loss of contiguous space beyond the free loss suggests fragmentation. Either warning gives a nonzero exit. Multiple heap regions and different workload phases can change the result. Inspect allocations before attributing a leak. A clean trend cannot rule out slow leaks. No physical soak is implied by host regression.

## Build comparison

The pre-change and post-change builds used the same uploader packages, board and flags per row. C3 resource budgets passed. CYD has only an esp32dev target and was compiled separately. Values are bytes. Static RAM excludes runtime heap.

| Environment | Flash before | Flash after | RAM before | RAM after |
| --- | ---: | ---: | ---: | ---: |
| WirelessHaptic DRV2605L esp32c3 | 731780 | 731916 | 37908 | 37924 |
| WirelessHaptic Simple esp32c3 | 713134 | 713280 | 37668 | 37684 |
| WirelessHaptic leader esp32c3 | 865748 | 865896 | 41660 | 41684 |
| WebFastLed esp32c3 | 886266 | 886484 | 41524 | 41548 |
| HaxelCYDController esp32dev | 668993 | 669025 | 36776 | 36776 |
