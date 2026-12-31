# StartupHealth

Defer C3 OTA acceptance until the product reports sustained progress. Count consecutive failed starts and enter a minimal recovery mode before starting product peripherals.

## Decision source

[StartupPolicy.lean](StartupPolicy.lean) defines two decision trees. Lean evaluates those same trees in the proofs and emits C++11 constexpr functions in [StartupPolicy.generated.h](src/StartupPolicy.generated.h). No Lean runtime, heap or extra device storage is needed. PlatformIO uses the checked-in header, so ordinary device builds work without Lean.

The boot rule selects watch, repair or rollback from the forced flag, counted failures, pending state and availability of a fallback. The progress rule checks faults and the previous progress gap before considering acceptance. A frame arriving exactly 5,000 ms late cannot conceal a stall. Healthy pending images require fresh progress at or after 30,000 ms. Known images stabilize at 10,000 ms.

## What Lean checks

The first three theorems compare the trees with independent specifications and derive acceptance conditions. Nine more check the production translation and reset arithmetic.

* `Target.bootAll` and `Target.pollAll` prove the independent target expressions agree with the policy for all Boolean and UInt32 inputs. `Target.exactText` checks equality of the complete generated header and the target rendering inside the Lean kernel. Regression then checks the file on disk, normalizing CRLF. This is translation validation for this particular header. Any intentional change, even formatting, requires updating and reviewing the witness.
* `Target.rollover` recovers any duration from 0 through 4,294,967,295 ms, including across the clock boundary. `Target.elapsedPoll` applies this result to both the observation interval and the old progress gap. After a full period, timestamps alone are ambiguous.
* `Target.rtcAll` covers the packed flag word and forced repair, including software timeout resets. `Target.invalidRecord` excludes a failed integrity or image check. `Target.armedStep` verifies packing and re-reading a normal streak. `Target.thirdCrash` selects rollback or repair from a count of two after a further crash. Count saturates at three. Previously a retained low byte of 255 could overflow into the armed bit.

The formal boundary is a small typed expression language with explicit C++ spelling and unsigned 32-bit semantics. Trust the primitive spellings, signatures, field bindings, preprocessor, compiler and platform ABI. There is no proof for arbitrary C++, the compiled binary or the hand-written adapter. Clock readings, progress freshness, RTC retention, reset classification, scheduling and OTA calls remain external assumptions. The XOR stamp detects mismatches but cannot rule out collisions.

## Contract

Include C3Startup.h once from the application translation unit. Call startupHealth::begin() before user initialization and service(healthy, progress) from the main loop. Use the product's advancing counter, even with no serial host. A five-second gap fails startup. Each poll uses unsigned milliseconds. Known images finish after ten seconds. Pending images require thirty seconds. The independent one-shot ESP timer expires after sixty seconds from begin, including setup. It needs the timer task to run. Keep hardware watchdogs enabled for scheduler failures.

The Arduino weak hook defers acceptance. A failed pending image with a valid fallback requests rollback first. If unavailable or refused, the adapter requests a software reset with a repair marker. A new image, cold start or intentional restart breaks the crash streak. Three consecutive early panic, watchdog or marked timeout failures select repair on the next boot. The 12-byte RTC record is checked for stale data and keyed to the ELF. It is not persistent across loss of power.

## Consumers and costs

Ember and Ember audio use rendered frames. Haxel Wi-Fi and BLE use engine ticks and engine faults. DeafDoorbell Leader uses completed cycles, ESP-NOW readiness and storage health. C3 only. The policy has no heap allocation. The platform adapter allocates one ESP timer during startup. Repair activates the product's radio stack for up to five minutes. Read [Recovery.md](../../Recovery.md) for operational limits.

FieldTrace.h compiles out application logging at preprocessing time when APOTHEOSIS_FIELD is defined. Never put functional side effects inside C3_TRACE. Preserve command protocols on all serial-controlled devices. Diagnostic builds keep their normal output.

## Verification

From ESP32Codes, use Lean 4.22.0 and a g++ compatible C++11 compiler. Set LEAN and CXX to executable paths if needed. The checker also finds the Windows Lean release extracted under %LOCALAPPDATA%\\Apotheosis\\lean-4.22.0-windows before trying PATH.

1. Change the decision tree. Review changes to the independent specification separately. Never suppress failed proofs, introduce axioms or hand-edit emitted files.
2. Run `node _tooling/startup-policy.js --write`. Review both the header and `apotheosis/startup-vectors.js`. The latter encodes the same 64 boot and 864 polling comparisons used in C++ assertions. It contains no device data.
3. Run `node _tooling/startup-policy.js` for a read-only proof, allowed-axiom, compiler and drift check. A missing tool, unexpected version, incomplete proof or stale file fails the check.
4. Run `node _tooling/regression.js --affected PlatformIO/00_SharedCode/StartupHealth/StartupPolicy.lean` for the dependency selection and negative controls. Four temporary mutations cover early acceptance, a reversed comparison, an exception at an unsampled gap and a clock error. Full regression and promotion require the production proof evidence.

Run node _tooling/test-modules.js startup-health field-trace and node _tooling/regression.js. Rebuild each affected C3 target and compare its deployment image separately. Simulated resets do not verify an installed bootloader, physical RTC retention or safe external pull resistors.
