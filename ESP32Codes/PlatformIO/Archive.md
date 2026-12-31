# Lifecycle and historical material

[The registry](lifecycle.json) covers each PlatformIO project root. A stable id identifies a project across path changes. Stage is a maintenance decision, independent of capability tags, chip support and hardware verification.

| Stage | Meaning |
| --- | --- |
| maintained | Current development or supported integration |
| diagnostic | Focused test, fixture or hardware bring-up |
| experiment | Exploratory work, including fresh starter projects |
| reference | Example or comparison implementation worth consulting |
| archived | Historical or compatibility entry retained in place |

## In-place archive

| Project | Reason | Related implementation |
| --- | --- | --- |
| cymaSpaceStarFFT | Timing study without LED frame transmission in the main loop | cymaSpaceStarFFTPrototype3 |
| cymaSpaceStarFFTPrototype2 | Earlier fill and fade policy retained for comparison | cymaSpaceStarFFTPrototype3 |
| ESP32NOW/Sender_DOITESP32 | Same board environments and sending logic, retained as an alias | [Sender](04_Communications/ESP32NOW/Sender/README.md) |

The CymaSpace entries are independent experiments. Prototype3 is a comparison point with different behavior. Do not substitute it automatically. The sender paths intentionally track the same implementation. Use Git for frozen history. Archive classification leaves project locations, setup keys, build access and dependency tests intact.

To archive, review actual behavior and unique board support. Set stage to archived, write a reason and point related to a non-archived registry id. To restore, select the appropriate active stage and remove reason and related. Keep the original id, check incoming links and run `node _tooling/audit.js --check`. For a physical move, migrate path-based uploader data explicitly. An id alone cannot relocate saved setups.

## Other historical artifacts

- 04_Communications/ESP32WebsiteControlledPWM_legacy contains the Arduino analogWrite entry point. Run node _tooling/export-pwm.js to assemble its standalone sketch with shared headers. The local export contains the original project configuration and must stay private. The older RFID reader .ino.bak under ESP32NOW/PCC_Capstone_Course_2025 is a source backup. Neither is a PlatformIO project root.
- DeafDoorbell Leader firmware_legacy.bin and web distribution ZIPs are snapshots. Rebuild from the selected source for fresh release evidence. The leader-legacy environment remains useful for mixed installations and stays selectable.
- Keep board-specific projects with distinct wiring or algorithms available. Age, name and missing C3 support alone are insufficient reasons to retire them.
