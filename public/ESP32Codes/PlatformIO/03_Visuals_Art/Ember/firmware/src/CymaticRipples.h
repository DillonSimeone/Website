#pragma once
// Concentric shells on the Pixelblaze cube. Each face has identical radii,
// including rotated faces and alternating serpentine rows.
namespace cymatic {
struct Wave {
    float radius = 2, width = 0, level = 0, speed = 0;
    CRGB color;
};
static Wave waves[8];
static float push = 0;
static uint32_t onsets;
static float lastHz = 0;

static float position(int pixel) {
    float x = (pixel % 8) / 7.f - .5f;
    float y = ((pixel / 8) % 8) / 7.f - .5f;
    return (sqrtf(.25f + x*x + y*y) - .5f) / .3660254f;
}

// Log-frequency interpolation stops at violet at the 8 kHz Nyquist limit.
static CRGB spectrum(float hz) {
    const CRGB stops[] = {
        CRGB(255,12,4), CRGB(255,54,4), CRGB(246,142,6), CRGB(115,230,18),
        CRGB(5,216,125), CRGB(6,160,255), CRGB(56,50,255), CRGB(169,28,248)
    };
    if (!std::isfinite(hz)) hz = 62.5f;
    float octave = log2f(fmaxf(62.5f,hz)/62.5f);
    int i = constrain((int)octave, 0, 6);
    return blend(stops[i],stops[i+1],safeByte((octave-i)*255));
}

static void spawn(float hz, float level, float volume=0) {
    Wave* slot = waves;
    for (auto& wave : waves) if (wave.radius>slot->radius) slot = &wave;

    slot->color = spectrum(hz);
    slot->width = .21f - .009f*log2f(fmaxf(hz,62.5f)/62.5f);
    slot->radius = -.1f;
    slot->level = level;
    slot->width *= settings.ringWidth*.01f;
    slot->speed = settings.ringSpeed*.01f*(hz<188?.8f:hz<1375?1.35f:2.f)*(1+volume*settings.speedBoost*.01f);
    lastHz = hz;
    ++onsets;
}

static void listen(float dt) {
    static float since=2, elapsed=0, avg[3]={}, cooldown[3]={};
    since+=dt;
    elapsed+=dt;
    push*=expf(-dt*5);
    for (float& timer:cooldown) timer-=dt;
    if (!settings.micSource) {
        if (since>=1.35f) {
            const float notes[]={110,330,660,1760,330,2640,440,220};
            spawn(notes[onsets%8],.36f);
            since=0;
        }
        return;
    }
    static uint32_t sequence;
    audio::Snap s;
    audio::getSnap(s);
    if (!s.sequence || sequence==s.sequence) return;
    sequence=s.sequence;
    const bool analog=settings.micSource==2;
    const float threshold=settings.rippleThreshold*(analog?1.f:.65f/1250.f);
    const float excess=s.mad-threshold;
    const float volume=constrain(excess/(analog?settings.ringRange:settings.ringRange/60.f),0.f,1.f);
    const float level=settings.volumeBrightness?.08f+.92f*volume:1.f;
    push=fmaxf(push,volume);
    for(auto& w:waves) if(w.radius<.03f) w.level=fmaxf(w.level,level);
    // Pixelblaze-style independent bass, mid and high onset detectors.
    const int edges[]={0,1,4,8};
    const float decay[]={.06f,.05f,.04f};
    const float hold[]={.130f,.090f,.055f};
    for(int band=0;band<3;band++) {
        float energy=0,peak=0,hz=0;
        for(int i=edges[band];i<edges[band+1];i++) {
            float mag=s.magnitudes[i];
            if(analog && s.hz[i]<90) mag*=.28f;
            energy+=mag;
            if(mag>peak) {peak=mag;hz=s.hz[i];}
        }
        avg[band]+=decay[band]*(energy-avg[band]);
        if(elapsed<.45f || excess<=0 || !peak || cooldown[band]>0) continue;
        if(analog && hz<90 && excess<threshold) continue;
        const float gap=settings.ringGap*.001f;
        const bool attack=energy>avg[band]*(1.3f+.05f*band)+.001f;
        const bool sustained=volume>.08f && since>=gap/(1+3*volume) && hz==lastHz;
        if(!attack && !sustained && since<gap/(1+3*volume)) continue;
        if(!attack && !sustained && peak<.25f*s.magnitudes[0]) continue;
        spawn(hz,level,volume);
        cooldown[band]=hold[band]*gap/.72f;
        since=0;
    }
}

static void render(int count,float dt,float gate) {
    static float distance[64];
    static bool initialized;
    if (!initialized) {
        for (int i=0;i<64;i++) distance[i]=position(i);
        initialized=true;
    }
    for (auto& w : waves) {
        const float nudge=settings.ringSpeed*.01f*(1+push*settings.speedBoost*.01f);
        w.radius+=dt*fmaxf(w.speed,push>0.05f?nudge:0.f);
    }
    listen(dt);
    for (int i=0;i<min(count,64);i++) {
        CRGB color = CRGB::Black;
        float strongest = 0;
        for (const auto& w : waves) {
            float d = fabsf(distance[i]-w.radius);
            if (d>=w.width) continue;
            float v = 1-d/w.width;
            float value = v*v*(3-2*v)*(1-settings.ringFade*.01f*w.radius)*w.level;
            // Keep the hue of the strongest crest, never add to white.
            if (value>strongest) { strongest=value; color=w.color; }
        }
        color.nscale8(safeByte(255*strongest*gate));
        leds[i]=color;
    }
    for (int i=64;i<count;i++) leds[i]=leds[i%64];
}
}
