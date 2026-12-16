# Version 5

Commercial-v5.mp4 is the 65-second master. Version5.blend contains the
animation, LED textures and synchronized scene score. Keep Configurator.mp4
next to the Blender file for the live GUI texture. The edit adds captions,
a four-lane LED readout, one second at rest, bloom, dance trails and a
ten-second product card. The duel includes bright flashes against black.

## Changes

- The six assemblies use CAD LED sections of 440, 406, 332, 460, 365 and
  424 mm. None of the roots is scaled. The guard is 42.6 x 75 x 111 mm.
  Its solid and both cover geometries match across all six builds.
- Four flexible PCB strips with 19 packages each are bonded to the rod.
  The firmware addresses run 0 to 18 up, 19 to 37 down, 38 to 56 up
  and 57 to 75 down. The physical tape, sleeve texture and four-column
  overlay share that ordering. The housing slides over the bare end.
- The camera blends toward the lock from frames 207 through 246. The
  animation renders as one continuous shot through that section.
- A seeded draw selects peak energy targets. Each stroke stops, drains
  at 0.6 per second and stays dark before the next stroke. The inputs
  are choreographed, not recorded IMU data. Firmware-style truncation
  lights floor(76 * energy) addresses. The label reports peak energy,
  not instantaneous lumens. The wrapped LED readout shows the first
  baton's current pattern, including strips hidden behind the core.
- The mirror and contact scenes retain the version 4 timing relative to
  their own cues. The delta pulses are a visualization effect.

## Rebuild

See Version4.md for environment details. Run from 11-LightBaton using
PowerShell. Node is required during Blender generation to request the
six CAD geometries from check.mjs. Keep Configurator.mp4 in this directory.

    python src/cards.py
    node src/check.mjs --meshes | Set-Content meshes.jsonl -Encoding ascii
    python -B src/test5.py
    node src/joints5.mjs
    python -B src/score5.py
    X:\Blender\blender.exe -b -P src/v5.py
    X:\Blender\blender.exe -b Version5.blend -P src/validate5.py
    X:\Blender\blender.exe -b Version5.blend -P src/pack5.py
    python -B src/finish5.py
    python -B src/review5.py

The checks cover CAD intersections with a conservative strip envelope,
keyed frame bounds, PCB geometry, address order, camera continuity,
light decay and encoded picture and sound timing. They do not validate
material behavior, strength or continuous contact dynamics.
