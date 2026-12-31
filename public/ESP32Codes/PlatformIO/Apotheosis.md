# Apotheosis handoff

Start at [ESP32Codes instructions](../AGENTS.md), then [PlatformIO conventions](AGENTS.md) and any nearer project instructions. CLAUDE.md and GEMINI.md at ESP32Codes point to the same root instructions. Run the commands below from ESP32Codes unless specified otherwise.

## What has evidence

| Phase | Assessment | Evidence |
| --- | --- | --- |
| 0 | Delivered | [Catalog](../_tooling/uploader/catalog.js), [tags](../_tooling/uploader/tags.json), [build isolation](../_tooling/uploader/README.md#build-isolation) and shared input fingerprints |
| 1 | Delivered | [Audit](../_tooling/audit.js), [benchmark](../_tooling/benchmark.js), resource limits and [paired measurements](Modularization.md) |
| 2 | Delivered | [C3 template](../_tooling/templates/c3/), [generator](../_tooling/new-firmware.js) and [lifecycle registry](lifecycle.json) |
| 3 | Delivered for the exact duplicates | [Consolidation measurements](Modularization.md#exact-source-consolidation) and shared sender tests. Similar behavior still requires review. |
| 4 | Delivered | [Boot diagnostics](00_SharedCode/C3BootReport/MODULE.md), [I2S](00_SharedCode/I2sAudioInput/MODULE.md), [peer setup](00_SharedCode/EspNowPeer/MODULE.md) and [receive dispatch](00_SharedCode/EspNowReceive/MODULE.md) |
| 5 | Delivered for selected projects | [Build evidence](Modularization.md#build-evidence), WirelessHaptic [recorded replay](../_tooling/replay/README.md) |
| 6 | Delivered for the named splits | [Flagship comparisons](Modularization.md#flagship-firmware) plus separate [Ember](03_Visuals_Art/Ember/AGENTS.md) and [Haxel](02_Audio_Haptics/Haxel/AGENTS.md) guidance |
| 7 | Delivered | [Uploader workflow](../_tooling/uploader/README.md), [dependency selection](../_tooling/affected.js) and [promotion checks](../_tooling/promotion.js) |
| 8 | Delivered for the inventory | [In-place classifications](Archive.md), project READMEs and this handoff. Hardware evidence is specific to each build. |

Delivered means the named engineering capability exists. It does not establish release readiness for any particular environment.

## Start a firmware

From ESP32Codes with Node, the uploader dependencies, a C++11 host compiler and PlatformIO installed, run the following commands. See [uploader prerequisites](../_tooling/uploader/README.md) for compiler and replay dependencies.

```powershell
node _tooling/new-firmware.js PulseMeter
node _tooling/audit.js --check
node _tooling/regression.js --affected PlatformIO/PulseMeter/src/Envelope.h
```

Use an unused portable name. The generator creates PlatformIO/PulseMeter, records an experiment with a stable id and registers test/envelope.cpp via native in lifecycle.json. Keep this fixture path or update the host runner. The template lives outside the project scan. Change the template to improve future projects. Existing generated projects own their source independently.

1. Reload the uploader and choose esp32c3. Build & measure and Save reference before edits. Use the USB CDC 115200 synthetic input check without external hardware. An isolated starter build measured 230008 bytes flash and 13620 bytes static RAM.
2. Replace the synthetic sample with a small driver. Keep time and I/O in the entry point, independent processing in Envelope.h and examples in test/envelope.cpp. Extend tests before changing the response. Keep board configuration in documented profiles. Set library paths relative to the actual project root.
3. Assign capability tags by project path component in [tags.json](../_tooling/uploader/tags.json). Restart the uploader after editing tags. Describe wiring, startup, bounds, recovery, measured costs and evidence in the project README. Choose the appropriate [lifecycle](Archive.md) independently. Never label a device verified based on its stage.
4. Run the audit before modifying shared headers. Inspect consumers for every environment. Test affected uses Git changes, while --affected accepts explicit paths. Unknown mappings trigger full host regression. Neither command builds targets. Rebuild affected C3 environments separately. Keep BLE and Wi-Fi variants separate. Rebuild LittleFS for portal changes.
5. Run `node _tooling/regression.js` and use Check readiness against the saved reference. [Budgets](../_tooling/budgets.json) default to 95% of flash and static RAM limits with tighter flagship overrides. Inspect dynamic heap and timing separately. Retain matching settings and build inputs. Record environment, revision, wiring, expected boot and actual test outcome with each release.
6. Keep simulations, [device acceptance](../_tooling/uploader/README.md#device-acceptance) and [physical fixture evidence](../_tooling/bench/README.md) distinct. Recheck board, port and setup each session. The Ember offline fixture filesystem differs from normal portal data. Flash only with authorization.

## Maintain the interactive guide

Open [the guide](../apotheosis/index.html) directly. It uses local assets and a static replica. Nothing connects to an uploader, runs a build or touches USB. The four practice pairs come from the SuperMini C3 boot acceptance table in Modularization.md. Update library examples in report.js alongside API changes.

Run `node _tooling/apotheosis.js` then `node _tooling/apotheosis.js --check` after inventory, source or documentation changes. This requires Git history at 0974ff9d. The audit validates the registry, project READMEs and resolved dependencies. The public export includes project names, paths, tags, stages, consumer mappings, test selection and aggregate measurements. Keep logs, credentials and device-specific evidence out of it.

To refresh the recorded test counts, capture a successful full run outside the Git-visible tree. Check the exit status before importing. The importer expects Node's spec reporter. It retains public Node test titles, native fixture identifiers, counts and named campaign totals in _tooling/regression-summary.json. Ordinary snapshot regeneration reuses this evidence without running tests.

```powershell
$log = Join-Path $env:TEMP 'esp32-regression.log'
node _tooling/regression.js 2>&1 | Tee-Object -FilePath $log
if ($LASTEXITCODE -eq 0) {
  node _tooling/apotheosis.js --record $log
}
```

[Footprint methodology](../_tooling/footprint.js) compares Git-visible ESP32Codes files including pending changes, excluding the generated snapshot. Text uses LF. Four graphics headers and test directories are excluded from PlatformIO firmware. Direct callers use shared header names, including external src_dir. The dependency index additionally follows family modules and build options. Repeated ten-line windows are a proxy for copy maintenance. Neither this scan nor the exact-file audit measures defect rates, time savings or functional equivalence.


## Overlap and regression lab

See [Overlap.md](Overlap.md) for the reasoning behind shared boundaries and remaining matches. Run `node _tooling/overlap.js` to review normalized duplicates and possible cross-project behavior. Inspect code before merging candidates.

The silent stress chamber uses the successful run's test names and counts. Timing, collisions, serial sequence and dialogue are illustrative. Review public test titles for sensitive data before --record. The script expects UTF-8 Node spec output. Run `node _tooling/check-chamber.js` after regeneration. Verify animations manually in section 04, including scrolling away, switching tabs, reduced motion and the final loop. The guide has no device access.

The chamber uses a 30-second visible-time clock and fixed 120 Hz physics in apotheosis/chamber-physics.js. PASS and C++ rows kick the board and shake the room. Five injection events fire tracking pulses. Two illustrated blackout windows group the recorded cut points. Cable swelling, launch, skid and the final sweep are timed in chamber.js and the simulation. Pass intensity is artistic and does not reflect measured device load. The round counter lasts until a page reload. Only the sweep clears physical debris. Short-lived sparks are light effects. Keep the timeline, phase boundaries and _tooling/check-chamber.js aligned.

The chamber supports pointer capture for dragging, flicking parts and triggering shockwaves on empty space. Keep held parts and board position across the sweep. The clock and physics use visible time. Pausing, losing pointer capture or hiding the document cancels a grab without adding throw velocity. Check touch scrolling outside the canvas, sleep motion and cleanup manually.

The uptime panel takes its run counts from the doorbell-uptime fixture in the recorded full suite. Its slider illustrates a single deferred heartbeat check. To repeat the accelerated campaign see [virtual uptime](../_tooling/tests/virtual-esp32/README.md#accelerated-uptime).

The time warp selector changes playback between 0.5x and 4x. One playback second represents 16 virtual days until the clock reaches day 400. The strip illustrates an outage, fragmentation, deliberate retention and cleanup. Evidence below it comes from the recorded full suite. Review [coverage and physical heap sampling](../_tooling/tests/soak/README.md) before interpreting these results.

The AED timeline in section 04 illustrates a [Rejuvenation](00_SharedCode/Rejuvenation/MODULE.md) handoff. Its count comes from the native fixture. The [Jumperless procedure](../_tooling/jumperless/README.md) covers separate physical evidence and electrical limits.

## Learn by building

Start with [Apotheosis for Dummies](../apotheosis/learn.html). Generate Firefly, exercise the active-low LED, add analog input and filtering, then trace the same boundaries in Ember and Haxel. Keep the starter and guide aligned. Run node --test _tooling/guide.test.js from ESP32Codes and build the three examples for esp32c3 after edits.

The [Lean compiler lab](../apotheosis/lean.html) starts with a sandbox. Use `node _tooling/check-lean.js` for those optional examples. Its [firmware inspector](../apotheosis/lean.html#production) uses the 928 actual Lean and C++ comparison cases. Use `node _tooling/startup-policy.js` for the production checks and follow [StartupHealth](00_SharedCode/StartupHealth/MODULE.md) to change the rules. The browser does no proof checking. The proofs do not establish compiler equivalence, bootloader behavior or peripheral safety.

Read [Recovery](Recovery.md) before designing OTA. Follow the [silent field workflow](../_tooling/uploader/README.md#build-a-silent-c3-application) after diagnostic acceptance.

## Read by depth

Start with the [illustrated field guide](../apotheosis/field-guide.html) for the signal path and plain-language outcomes. Expand individual notes for implementation details. The [physical recovery results](Recovery.md#ember-runtime-recovery) belong to a dedicated instrumented app. Follow the [isolated bench procedure](../_tooling/bench/ember-health/README.md) only with authorization for a spare. Keep deliberate stalls out of automatic regression and remove the test image afterwards.

The public guide reads aggregate counts from snapshot.js. Keep clock acceleration, virtual failures, operator observations and physical measurements distinct. After edits run node _tooling/apotheosis.js, repeat with --check, then run node _tooling/check-chamber.js and node --test _tooling/guide.test.js. Never publish raw traces or device identifiers.

Read the [scheduler and upload results](Recovery.md#scheduler-and-update-interruptions) before changing Ember's watchdog, TCP timeouts or upload handlers. Keep the [bench stages](../_tooling/bench/ember-health/README.md#scheduler-and-update-interruptions) separate from normal builds and automated promotion. For the public [interruption explorer](../apotheosis/field-guide.html#interruptions) use the recorded image length and flash readback boundaries from the same trial. A reset during an upload does not establish resilience to electrical power loss.
