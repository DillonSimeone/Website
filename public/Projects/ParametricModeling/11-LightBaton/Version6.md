# Mirror, version 6

Commercial-v6.mp4 replaces only the Mirror shot of the Version 5 edit and
retimes its audio. Mirror-preview.mp4 contains the ten-second shot alone.
Keep Configurator.mp4 next to Version6.blend.

The shot uses one simulation clock. src/mirror.py samples wrist trajectories,
computes a virtual MPU specific force and gyro at the handle, and integrates
the motion magnitude with the handle defaults. Every 30 ms the latest float
energy becomes the receiver target. Each nominal 10 ms follower update adds
6 * dt * (target - current), snapping if the prior difference is below 0.001.
The handle truncates to 76 addresses. The receiver rounds to 74. Each wall
column is a vertical copy of that follower strip. Hue advances every 20 ms.
Mirror.csv records all the steps. There are no independent target percentages.

This is a software reproduction of reactiveHandleLightMotion and
reactiveFollowerLightMotion, not a radio recording. It assumes fixed-channel
delivery without packet loss, aligned hue clocks and nominal loop timing.
Real loop time includes LED updates and scheduling overhead.

Rebuild from 11-LightBaton with the tools in Version5.md and Version5.blend,
Commercial-v5.mp4 and Configurator.mp4 present.

    node src/check.mjs --meshes | Set-Content meshes.jsonl -Encoding ascii
    python -B src/mirror.py
    python -B src/score6.py
    X:\Blender\blender.exe -b Version5.blend -P src/v6.py
    X:\Blender\blender.exe -b Version6.blend -P src/pack6.py
    X:\Blender\blender.exe -b Version6.blend -P src/validate6.py
    python -B src/finish6.py
    python -B src/review6.py
