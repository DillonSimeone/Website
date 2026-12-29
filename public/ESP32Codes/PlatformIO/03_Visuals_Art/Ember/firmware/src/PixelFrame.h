#pragma once
#include "RenderTune.h"

static inline uint8_t safeByte(float v) {
    if (!std::isfinite(v) || v <= 0.0f) return 0;
    if (v >= 255.0f) return 255;
    return (uint8_t)v;
}

#include "CymaticRipples.h"

struct FrameState {
    double clock = 0;
    float sunHue = 0;
    float sunPower = 0;
    float sunHz = 0;

    void render(const vm::Program* p, const RenderTune& tune, int n, int txCount, float dt, float env) {
        float vars[vm::MAX_VARS];
        clock += (double)dt * (double)tune.speed * 0.01;
        float t = (float)fmod(clock, 86400.0);
        uint8_t mixAmount=tune.trail?safeByte(255*(1-expf(-dt*1000/tune.trail))):255;

        if (p && p->reactive && !p->sun && tune.threshold>0 && audio::mad()<=tune.threshold) env=0;
        // Fast-path when completely faded out: clear strip without running VM for 500 pixels
        if (env <= 0.0005f) {
            fill_solid(leds, txCount, CRGB::Black);
        } else if (p && p->cymatic) {
            cymatic::render(n, dt, env);
            if (txCount > n) fill_solid(leds+n, txCount-n, CRGB::Black);
        } else if (p && p->sun) {
            audio::Snap snap;
            audio::getSnap(snap);
            int peak=0;
            for(int b=1;b<8;b++) if(snap.magnitudes[b]>snap.magnitudes[peak]) peak=b;
            sunHz=std::isfinite(snap.hz[peak]) ? snap.hz[peak] : 0.0f;
            if (!std::isfinite(sunHue)) sunHue = 0.0f;
            if (!std::isfinite(sunPower)) sunPower = 0.0f;
            if(sunHz>0 && std::isfinite(snap.magnitudes[peak]) && snap.magnitudes[peak]>.001f) {
                float hue=constrain(log2f(sunHz/62.5f)/7.f,0.f,1.f)*.79f;
                sunHue+=(hue-sunHue)*(tune.transition?1-expf(-dt*1000/tune.transition):1);
            }
            float power=tune.response(snap.mad);
            if (!std::isfinite(power)) power = 0.0f;
            // Silence changes the target. Follow it at the same rate in either direction.
            const float responseRate = 1.25f * exp2f((tune.speed - 10) / 43.f);
            sunPower += (power - sunPower) * (1.f - expf(-dt * responseRate));
            // Symmetric coordinates share one radial sample on all five faces.
            static uint8_t index[64];
            static float radius[10];
            static bool mapped=false;
            if (!mapped) {
                for (int i=0;i<64;++i) {
                    int x=abs(2*(i%8)-7)/2, y=abs(2*(i/8)-7)/2;
                    int row=max(x,y);
                    index[i]=row*(row+1)/2+min(x,y);
                    radius[index[i]]=hypotf(x+.5f,y+.5f)/8.f;
                }
                mapped=true;
            }
            const float light=sqrtf(sunPower);
            CRGB palette[10];
            for(int j=0;j<10;++j) {
                const float r=radius[j];
                float disk=constrain((sunPower*.78f-r+.12f)*4.2f,0.f,1.f);
                float v=sunPower>0?constrain((disk-.5f)*tune.contrast*.01f+.5f,0.f,1.f)*light:0;
                float h=sunHue+tune.hue/360.f+.055f*r+.018f*sinf(t*2-r*8);
                CRGB color=CHSV(safeByte((h-floorf(h))*255),safeByte((.80f+.32f*r)*tune.saturation*2.55f),
                    safeByte(v*tune.gain*2.55f*env));
                palette[j]=color;
            }
            for(int i=0;i<min(n,64);++i) {
                const auto& color=palette[index[i]];
                leds[i]=mixAmount==255?color:blend(leds[i],color,mixAmount);
            }
            for(int i=64;i<n;i++) leds[i]=leds[i%64];
            if(txCount>n) fill_solid(leds+n,txCount-n,CRGB::Black);
        } else if (p) {
            // Initialise frame-constant reserved slots; copy per pixel so user vars reset cleanly.
            float baseVars[vm::MAX_VARS] = {0};
            baseVars[vm::VAR_N]          = (float)n;
            baseVars[vm::VAR_PIXELCOUNT] = (float)n;
            baseVars[vm::VAR_T]          = t;
            baseVars[vm::VAR_TIME]       = t;
            baseVars[vm::VAR_PI]         = (float)M_PI;
            baseVars[vm::VAR_TAU]        = (float)(2.0 * M_PI);
            baseVars[vm::VAR_MOTION]     = 0.0f;
            baseVars[vm::VAR_GATE]       = env;
            baseVars[vm::VAR_FADE]       = env;
            const uint8_t varCount = (p->numVars <= vm::MAX_VARS) ? p->numVars : vm::MAX_VARS;

            for (int i = 0; i < n; i++) {
                memcpy(vars, baseVars, varCount * sizeof(float));
                vars[vm::VAR_I]     = (float)i;
                vars[vm::VAR_INDEX] = (float)i;
                vm::RunResult r;
                if (vm::exec(p, vars, r)) {
                    if (r.useRGB) {
                        leds[i] = CRGB(
                            safeByte(r.r * env * 255.0f),
                            safeByte(r.g * env * 255.0f),
                            safeByte(r.b * env * 255.0f));
                    } else {
                        float hh = std::isfinite(r.h) ? (r.h - floorf(r.h)) : 0.0f;
                        if (hh < 0) hh += 1.0f;
                        hh+=tune.hue/360.f;
                        float value=r.v>0?constrain((r.v-.5f)*tune.contrast*.01f+.5f,0.f,1.f):0;
                        CRGB color=CHSV(safeByte((hh-floorf(hh))*255),
                            safeByte(r.s*tune.saturation*2.55f),safeByte(value*tune.gain*env*2.55f));
                        leds[i]=mixAmount==255?color:blend(leds[i],color,mixAmount);
                    }
                } else {
                    leds[i] = CRGB::Black;
                }
            }
            if (txCount > n) {
                fill_solid(leds + n, txCount - n, CRGB::Black);
            }
        } else {
            fill_solid(leds, txCount, CRGB::Black);
        }
    }
};
