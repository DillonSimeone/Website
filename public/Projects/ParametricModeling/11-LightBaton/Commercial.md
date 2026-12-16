# Light Baton commercial

Commercial.mp4 is the finished 44-second movie. Keep Configurator.mp4 beside
Commercial.blend for the animated monitor. The six models use the default
CAD meshes scaled along the length and across the diameter. Their motion,
bounce, roll and strikes are choreographed. LED brightness follows simulated
tip speed during the solo and scheduled contacts during the duet. The sleeve
shaders approximate diffusion and emitter spacing. They do not run the firmware.

To regenerate from the 11-LightBaton directory in PowerShell, use

    python src/cards.py
    node src/check.mjs --meshes | Set-Content meshes.jsonl -Encoding ascii
    X:\Blender\blender.exe -b -P src/commercial.py
    python src/finish.py
    X:\Blender\blender.exe -b Commercial.blend -P src/pack_audio.py

The card generator uses Pillow and Windows Arial. The scene targets Blender
4.4 Cycles with OptiX. The last steps use NumPy, SciPy and FFmpeg to synthesize
audio, hold the final frame, encode the movie and pack its score into Blender.
To refresh the optional GUI recording, install playwright-core under
$env:TEMP\batonshot and use Chrome with the following commands before rendering.

    node src/capture.cjs
    ffmpeg -framerate 24 -i capture/%03d.jpg -pix_fmt yuv420p -crf 14 Configurator.mp4

# Ring lock fit plate

Download the plate again after changing the sliders. The two sleeve ends
and their matching open trim sections mate with the center ring. The lock
axes line up at the end of the bayonet travel. The default nominal 3 mm
diameter cuts 3.3 mm clearance and a 2.5 mm blind pilot. The depth control
is capped by the LED gap. The summary displays the effective depth.
The holes are unthreaded. No screw length or retention rating is implied.
Keep the prototype away from people during testing. Check for cracking,
loosening, pullout and intrusion into the LED path before considering use.
Run node src/check.mjs --plate to check nine diameter and depth combinations.

# Print checks

Run CheckOverhangs.bat at the ParametricModeling root. Pass PLA as an optional
argument to label the run. Both materials use the requested 45 degree rule.
The 0.6 mm nozzle is recorded for reference. The audit does not simulate
extrusions, material strength, cooling, warping or actual bed adhesion.

Python needs NumPy and SciPy. Node needs manifold-3d. STL files are read in mm.
Each edge-connected shell is tested independently, so nested cavity surfaces
and multipart meshes with coincident edges need manual review. The default
baton is regenerated from app.js, including the covers. Unexported geometry
from other projects is outside this scan.

OverhangReport.txt lists failures first, then passing parts. Align the indicated
source vector with printer +Z. A flat face on the bed is required. The search
samples 26 directions and up to 32 large face orientations, minimizing unsupported
area and preferring more bed contact on ties. It also tries in-plane rotations
for oversized bounds. Parts are evaluated separately, without plate packing.
Use Bambu Studio to confirm the orientation, especially for bridges and tall parts.
