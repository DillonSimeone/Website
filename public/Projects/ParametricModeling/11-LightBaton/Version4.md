# Light Baton commercial, version 4

Commercial-v4.mp4 is the 60-second master. Keep Configurator.mp4 beside
Version4.blend for the monitor texture. The Blender file contains the
animation, LED textures and synchronized scene score. The edit adds
titles, an extra second at rest on frame 394, highlight bloom, short
dance trails and a ten-second hold on the shop screen.

## Sequence

- Core and Bayonet share the same six sets of CAD parts. The black grips
  travel separately from the rods. The camera follows the first socket
  through its 22.5 degree twist and back to the assembled lineup.
- Motion and Mirror demonstrate 15, 46 and 76 lit addresses, approximately
  20, 60 and 100 percent. The 48-frame sweep spans 31 to 45 addresses
  to stay within 40 to 60 percent. The two banks each sample all 76
  addresses outward from center. They arrive at frame 660 and switch on
  at 666. They are hidden before the Delta and Duel shots.
- The impact-only duel uses 36 ceiling pendants at seeded random positions,
  with short staggered light pulses. There are bright flashes against black.

The level demonstrations use a scripted virtual motion trace calibrated
to the requested targets and passed through the firmware charge and decay
equation. The dance uses estimated angular speed. The LEDs use the same
rainbow encoding as version 3 with one common axial view through the
diffuser for legibility. Neither the strip routing nor the controlled input
trace represents recorded hardware data. Strike cues are timed to animation
contacts, not changes to the device firmware.

## Regeneration

Use the environment described in Version3.md. Run these commands from
11-LightBaton in PowerShell. The initial capture may be reused.

    python src/cards.py
    node src/check.mjs --meshes | Set-Content meshes.jsonl -Encoding ascii
    python -B src/test4.py
    node src/joints4.mjs
    python -B src/score4.py
    X:\Blender\blender.exe -b -P src/v4.py
    X:\Blender\blender.exe -b Version4.blend -P src/validate4.py
    X:\Blender\blender.exe -b Version4.blend -P src/pack4.py
    python -B src/finish4.py

The check scripts evaluate component intersections in the first and last
assembly lanes, world-space bounds for all six batons at displayed frames,
the response curve and the array switch. This is geometric animation
validation, not a physical snap-fit or impact strength test.
