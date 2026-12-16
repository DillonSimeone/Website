# Commercial V3

Commercial-v3.mp4 is the 54-second delivery. The GUI links to this cut.
Keep Configurator.mp4 beside Version3.blend. Blender packs the LED atlases,
cards and soundtrack. The rendered movie also has titles, short shutter
trails, highlight bloom and a held final card added in finish3.py.

## How the lights work

motion3.py mirrors the handle code in MotionAnalyzer.cpp, PatternEngine.h
and main.cpp. It estimates angular velocity and specific force at the
electronics bay from the keyed trajectory at 24 Hz. These are synthetic
samples. Gyro magnitude plus absolute acceleration magnitude above or below
gravity drives charge (0.1) and decay (0.6), clamped between zero and one.
The first floor(76 * energy) LEDs light, advancing the hue by two per pixel
and one per 20 ms. The shader uses a four-lane serpentine layout of 19 pixels
each, a FastLED-style rainbow conversion and 150/255 brightness. Strip routing,
staggered power-on hues, PETG transmission and the room light power are
visual assumptions. The startup sweep and timed delta gate are animation cues.
Neither changes device firmware. The latter sends a full pulse on contact
and fades to black in eight frames. Haptic audio is synthesized.

## Rebuild from 11-LightBaton in PowerShell

Use Blender 4.4 with OptiX, Python with NumPy, OpenCV, SciPy and Pillow,
Node with manifold-3d, Windows Arial and ffmpeg. The scripts write local
intermediates. See Commercial.md for the GUI capture process.

    python src/cards.py
    node src/check.mjs --meshes | Set-Content meshes.jsonl -Encoding ascii
    node src/check.mjs --assembly
    node src/check.mjs --macro
    python src/motion3.py
    python src/score3.py
    X:\Blender\blender.exe -b -P src/v3.py
    X:\Blender\blender.exe -b Version3.blend -P src/pack3.py
    X:\Blender\blender.exe -b Version3.blend -P src/validate3.py
    python src/finish3.py

The assembly and macro checks sample Manifold intersections every half
frame. validate3.py evaluates the saved animation curves at displayed
frames and checks world-space bounds against the table, floor, room,
console, and other batons. The macro shot simulates 0.9 percent radial
socket flex. These checks do not certify real material behavior or model
continuous rigid body dynamics. The contact frames use the extreme CAD
vertices. The desk was narrowed to clear a falling baton at frame 546.
pack3.py regenerates that frame and packs the soundtrack.
