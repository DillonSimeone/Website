#pragma once
// Curated Ambient Showcase patterns
struct ShowcasePattern {
    const char* name;
    const char* code;
};

static const ShowcasePattern kShowcasePatterns[] = {
    {
        "Shifting Rainbow",
        "// Smooth shifting rainbow across strip.\n"
        "h = i/n + time(8);\n"
        "hsv(h, 1, 1);"
    },
    {
        "Breathing Aurora",
        "// Slow organic colour wash, breathes in brightness.\n"
        "h = perlin1D(i*0.05 + t*0.1)*0.4 + 0.5;\n"
        "b = wave(time(6));\n"
        "hsv(h, 1, b*0.9 + 0.1);"
    },
    {
        "Fire Lick",
        "// Hot core, cooler tips, animated with perlin.\n"
        "y = i/n;\n"
        "flame = perlin2D(y*3, t*1.4);\n"
        "h = 0.05 - flame*0.05;\n"
        "v = clamp(flame*1.5 - y*0.4, 0, 1);\n"
        "hsv(h, 1, v);"
    },
    {
        "Ocean Swell",
        "x = i/n;\n"
        "swell = perlin2D(x*2, t*0.4);\n"
        "h = 0.5 + swell*0.1;\n"
        "s = 1 - swell*0.3;\n"
        "v = wave(x + t*0.1);\n"
        "hsv(h, s, v);"
    },
    {
        "Comet Trail",
        "// Bright head, decaying tail.\n"
        "head = time(4)*n;\n"
        "d = abs(i - head);\n"
        "d = min(d, abs(i - head - n));\n"
        "v = clamp(1 - d/8, 0, 1);\n"
        "v = v*v;\n"
        "hsv(0.6, 0.4, v);"
    },
    {
        "KITT Scanner",
        "// Knight-Rider sweep with falloff.\n"
        "pos = (triangle(time(3)))*n;\n"
        "d = abs(i - pos);\n"
        "v = clamp(1 - d/4, 0, 1);\n"
        "hsv(0, 1, v*v);"
    },
    {
        "Sparkle Snow",
        "// Twinkling stars, hash for stable per-pixel phase.\n"
        "phase = hash(i)*10;\n"
        "blink = wave(t*1.5 + phase);\n"
        "blink = pow(blink, 6);\n"
        "hsv(0.6, 0.2, blink);"
    },
    {
        "Plasma Field",
        "x = i/n;\n"
        "p = perlin2D(x*4 + t*0.3, t*0.2);\n"
        "h = p + time(20);\n"
        "hsv(h, 1, 1);"
    },
    {
        "Square Pulse",
        "// Hard-edged moving bars with adjustable duty.\n"
        "bar = square(i*0.1 + time(2), 0.4);\n"
        "hsv(time(15), 1, bar);"
    },
    {
        "Triangle Chase",
        "x = i/n;\n"
        "b = triangle(x*3 + time(4));\n"
        "hsv(x + time(10), 1, b);"
    },
    {
        "Lava Lamp",
        "x = i/n;\n"
        "blob = perlin2D(x*2.5, t*0.5);\n"
        "blob = smoothstep(0.45, 0.6, blob);\n"
        "h = mix(0.02, 0.12, blob);\n"
        "hsv(h, 1, blob*0.9 + 0.1);"
    },
    {
        "Heartbeat",
        "// Two-beat heartbeat envelope.\n"
        "p = frac(time(1.2));\n"
        "beat = pow(wave(p*2), 8) + pow(wave(p*2 + 0.3), 8)*0.7;\n"
        "hsv(0, 1, clamp(beat, 0, 1));"
    },
    {
        "Cylon Rainbow",
        "pos = triangle(time(5))*n;\n"
        "d = abs(i - pos);\n"
        "v = clamp(1 - d/6, 0, 1);\n"
        "hsv(i/n + time(8), 1, v);"
    },
    {
        "Twinkle Forest",
        "// Random forest of greens, occasional warm flicker.\n"
        "phase = hash(i)*7;\n"
        "brt = pow(wave(t*0.8 + phase), 4);\n"
        "h = 0.33 + hash(i+1)*0.06;\n"
        "if (hash(i+5) > 0.92) h = 0.07;\n"
        "hsv(h, 0.9, brt);"
    },
    {
        "Stripes",
        "// Four colour stripes, slow drift.\n"
        "stripe = floor(frac(i/n + time(8))*4);\n"
        "hsv(stripe*0.25, 1, 1);"
    },
    {
        "Bouncing Dot",
        "pos = triangle(time(2))*(n-1);\n"
        "v = i==floor(pos+0.5) ? 1 : 0;\n"
        "hsv(0.83, 1, v);"
    },
    {
        "Perlin Painter",
        "// Slow drifting hue painted by 2D noise.\n"
        "h = perlin2D(i*0.04, t*0.15);\n"
        "s = 0.6 + perlin1D(i*0.1 + 100)*0.4;\n"
        "hsv(h, s, 1);"
    },
    {
        "Strobe",
        "// Hard strobe at ~5 Hz, hue drifts.\n"
        "flash = square(time(0.2), 0.15);\n"
        "hsv(time(6), 1, flash);"
    },
    {
        "Pendulum",
        "// Smooth pendulum sweep using sine.\n"
        "s = wave(time(3));\n"
        "pos = s*(n-1);\n"
        "d = abs(i - pos);\n"
        "v = clamp(1 - d/3, 0, 1);\n"
        "hsv(0.55, 1, v*v);"
    },
    {
        "Galaxy",
        "// Deep blues and purples with bright stars.\n"
        "star = pow(wave(t*0.7 + hash(i)*9), 8);\n"
        "dust = perlin2D(i*0.1, t*0.2)*0.3;\n"
        "h = 0.72 + dust*0.1;\n"
        "v = star + dust*0.4;\n"
        "hsv(h, 1 - star*0.3, v);"
    },
    {
        "Frequency Rainbow",
        "// Bass=red, mids=green, highs=purple. Strip is divided\n"
        "// into 8 bands; each pixel's hue = its band index -> hue\n"
        "// (mapped 0..0.83 so the high end lands on magenta/purple).\n"
        "b = floor(i / n * 8);\n"
        "lev = band(b);\n"
        "hsv(b/8 * 0.83, 1, lev);"
    },
    {
        "Spectrum Bars",
        "// Each pixel maps to a band, lights up if level > threshold.\n"
        "b = floor(i / n * 8);\n"
        "thresh = (i/n - floor(i/n*8)/8) * 8;\n"
        "lev = band(b);\n"
        "h = b/8 * 0.83;\n"
        "on = lev > thresh ? 1 : 0;\n"
        "hsv(h, 1, on * lev);"
    },
    {
        "VU Meter",
        "// Pixels light up to the current VU level.\n"
        "// Green low, yellow mid, red top.\n"
        "level = vu();\n"
        "x = i/n;\n"
        "lit = x < level ? 1 : 0;\n"
        "h = (1 - x) * 0.33;\n"
        "hsv(h, 1, lit);"
    },
    {
        "Beat Pulse",
        "// Whole strip flashes on each beat.\n"
        "b = beat();\n"
        "hsv(time(20), 1, b);"
    },
    {
        "Bass Bloom",
        "// Bass drives brightness, ambient drift drives hue.\n"
        "h = perlin1D(i*0.05 + t*0.2);\n"
        "v = bass()*1.3 + 0.05;\n"
        "hsv(h, 1, clamp(v, 0, 1));"
    },
    {
        "Pitch Painter",
        "// Dominant pitch sets a moving point of colour.\n"
        "p = pitch();\n"
        "d = abs(i/n - p);\n"
        "v = clamp(1 - d*4, 0, 1) * (vu() + 0.1);\n"
        "hsv(p * 0.83, 1, v);"
    },
    {
        "Treble Sparkle",
        "// High frequencies trigger sparkles on random pixels.\n"
        "phase = hash(i)*7;\n"
        "flicker = wave(t*4 + phase);\n"
        "level = treble();\n"
        "v = pow(flicker, 8) * level * 4;\n"
        "hsv(0.7 + hash(i)*0.15, 0.3, clamp(v, 0, 1));"
    },
    {
        "Equalizer",
        "// Continuous spectrum across the strip - no hard band edges.\n"
        "x = i/n;\n"
        "bIdx = x * 7;\n"
        "b1 = floor(bIdx);\n"
        "b2 = b1 + 1;\n"
        "frac = bIdx - b1;\n"
        "lev = mix(band(b1), band(b2), frac);\n"
        "hsv(x * 0.83, 1, lev);"
    },
    {
        "Tile Bloom",
        "x = frac(i/8)*8 - 3.5;\n"
        "y = floor(frac(i/64)*8) - 3.5;\n"
        "r = (x*x+y*y)/32;\n"
        "hsv(0.78+r*0.22, 0.76, 0.1+0.7*wave(r-time(6)));"
    },
    {
        "Polar Silk",
        "x = abs(frac(i/8)*8 - 3.5);\n"
        "y = floor(frac(i/64)*8)/8;\n"
        "a = wave(y + 0.24*wave(x/5 + time(9)) - time(7));\n"
        "hsv(0.44+0.2*a, 0.84, 0.09+0.62*a*a);"
    },
    {
        "Solar Weave",
        "x=frac(i/8); y=floor(frac(i/64)*8)/8; r=sqrt((x-0.4375)*(x-0.4375)+(y-0.4375)*(y-0.4375)); hsv(0.06+x*0.1,1,wave(x+t*0.12)*wave(y-t*0.14));"
    },
    {
        "Prism Steps",
        "x=frac(i/8); y=floor(frac(i/64)*8)/8; r=sqrt((x-0.4375)*(x-0.4375)+(y-0.4375)*(y-0.4375)); hsv(floor((x+y)*4+t*1.5)/8,1,0.7);"
    },
    {
        "Moon Pool",
        "x=frac(i/8); y=floor(frac(i/64)*8)/8; r=sqrt((x-0.4375)*(x-0.4375)+(y-0.4375)*(y-0.4375)); hsv(0.6+r*0.15,1,wave(r*2-t*0.24));"
    },
    {
        "Lanterns",
        "x=frac(i/8); y=floor(frac(i/64)*8)/8; r=sqrt((x-0.4375)*(x-0.4375)+(y-0.4375)*(y-0.4375)); hsv(0.07+0.04*wave(y+t*0.1),1,pow(wave(x*2+t*0.16)*wave(y*2),2));"
    },
    {
        "Mint Rain",
        "x=frac(i/8); y=floor(frac(i/64)*8)/8; r=sqrt((x-0.4375)*(x-0.4375)+(y-0.4375)*(y-0.4375)); hsv(0.42,1,pow(wave(y+x*x*5+t*0.6),5));"
    },
    {
        "Sunset",
        "x=frac(i/8); y=floor(frac(i/64)*8)/8; r=sqrt((x-0.4375)*(x-0.4375)+(y-0.4375)*(y-0.4375)); hsv(0.86+y*0.24,1,0.45+0.5*wave(y*0.6+t*0.1));"
    },
    {
        "Diamond Drift",
        "x=frac(i/8); y=floor(frac(i/64)*8)/8; r=sqrt((x-0.4375)*(x-0.4375)+(y-0.4375)*(y-0.4375)); hsv(0.5+t*0.06,1,wave((abs(x-0.5)+abs(y-0.5))*2-t*0.3));"
    },
    {
        "Silk Road",
        "x=frac(i/8); y=floor(frac(i/64)*8)/8; r=sqrt((x-0.4375)*(x-0.4375)+(y-0.4375)*(y-0.4375)); hsv(x*0.7+t*0.04,1,pow(wave(y+wave(x+t*0.2)*0.4),4));"
    },
    {
        "Spectrum Towers",
        "x=frac(i/8); y=floor(frac(i/64)*8)/8; r=sqrt((x-0.4375)*(x-0.4375)+(y-0.4375)*(y-0.4375)); hsv(x*0.8,1,clamp((band(x*8)-y)*8,0,1));"
    },
    {
        "Bass Sun",
        "x=frac(i/8); y=floor(frac(i/64)*8)/8; r=sqrt((x-0.4375)*(x-0.4375)+(y-0.4375)*(y-0.4375)); hsv(0.04+r*0.1,1,clamp(bass()*2-r*2,0,1));"
    },
    {
        "Vocal Veil",
        "x=frac(i/8); y=floor(frac(i/64)*8)/8; r=sqrt((x-0.4375)*(x-0.4375)+(y-0.4375)*(y-0.4375)); hsv(0.38+y*0.24,1,mid()*wave(x+y+t*0.3));"
    },
    {
        "Crystal Rain",
        "x=frac(i/8); y=floor(frac(i/64)*8)/8; r=sqrt((x-0.4375)*(x-0.4375)+(y-0.4375)*(y-0.4375)); hsv(0.56+x*0.2,1,treble()*pow(wave(y+x*x*8+t),4));"
    },
    {
        "Beat Diamonds",
        "x=frac(i/8); y=floor(frac(i/64)*8)/8; r=sqrt((x-0.4375)*(x-0.4375)+(y-0.4375)*(y-0.4375)); hsv(0.87,1,beat()*wave((abs(x-0.5)+abs(y-0.5))*2));"
    },
    {
        "Pitch Beacon",
        "x=frac(i/8); y=floor(frac(i/64)*8)/8; r=sqrt((x-0.4375)*(x-0.4375)+(y-0.4375)*(y-0.4375)); hsv(pitch()*0.8,1,vu()*clamp(1-abs(x-pitch())*4,0,1));"
    },
    {
        "Stereo Petals",
        "x=frac(i/8); y=floor(frac(i/64)*8)/8; r=sqrt((x-0.4375)*(x-0.4375)+(y-0.4375)*(y-0.4375)); hsv(0.1+x*0.5,1,band(abs(x-0.5)*14)*wave(y+t*0.2));"
    },
    {
        "Level Tide",
        "x=frac(i/8); y=floor(frac(i/64)*8)/8; r=sqrt((x-0.4375)*(x-0.4375)+(y-0.4375)*(y-0.4375)); hsv(0.32-y*0.32,1,clamp((vu()-y+0.05*wave(x+t))*8,0,1));"
    },
    {
        "Octave Orbit",
        "x=frac(i/8); y=floor(frac(i/64)*8)/8; r=sqrt((x-0.4375)*(x-0.4375)+(y-0.4375)*(y-0.4375)); hsv(r,1,band(r*10)*wave(r*3-t*0.4));"
    },
    {
        "Cymatic Cube",
        "cymaticCube();"
    },
    {
        "White Light",
        "// Solid white light for workspace illumination.\n"
        "hsv(0, 0, 1);"
    }
};
