#pragma once
#include "PatternMath.h"

namespace haxel::patterns::builtin {

class AcceleratingBuzz : public IPattern {
public:
    const PatternMeta& meta() const override {
        static const ParamMeta p[] = {
            {"cycle_s","Cycle (s)",ParamType::FLOAT,1,12,5,nullptr},
            {"intensity","Intensity",ParamType::FLOAT,0,1,1.0f,nullptr},
        };
        static const PatternMeta m{
            "AcceleratingBuzz","time","time,accel","Buzz frequency accelerates over a cycle.",
            p,2,false,false,
        };
        return m;
    }
    bool setParam(const char* id, float v) override {
        v = clampToMeta(meta(), id, v);
        if (!strcmp(id,"cycle_s")) { cycle_ = v; return true; }
        if (!strcmp(id,"intensity")) { intensity_ = v; return true; }
        return false;
    }
    float sample(const PatternContext& ctx) override {
        float t = ctx.tMs * 0.001f;
        float mod = fmodf(t, cycle_);
        float v = 0.5f + 0.5f * sinf(t * (10.0f + mod * 20.0f));
        return clamp01(intensity_ * v);
    }
private:
    float cycle_ = 5.0f;
    float intensity_ = 1.0f;
};

class BouncingDecay : public IPattern {
public:
    const PatternMeta& meta() const override {
        static const ParamMeta p[] = {
            {"cycle_s","Cycle (s)",ParamType::FLOAT,1,10,4,nullptr},
            {"intensity","Intensity",ParamType::FLOAT,0,1,1.0f,nullptr},
        };
        static const PatternMeta m{
            "BouncingDecay","time","time,bounce","Bounce gaps that decay like a dropped ball.",
            p,2,false,false,
        };
        return m;
    }
    bool setParam(const char* id, float v) override {
        v = clampToMeta(meta(), id, v);
        if (!strcmp(id,"cycle_s")) { cycle_ = v; return true; }
        if (!strcmp(id,"intensity")) { intensity_ = v; return true; }
        return false;
    }
    float sample(const PatternContext& ctx) override {
        float t = ctx.tMs * 0.001f;
        float c = fmodf(t, cycle_);
        float decay = 1.0f - (c / cycle_);
        float bounce = fmodf(c * (2.5f + c * 1.5f), 1.0f);
        return bounce < 0.25f ? clamp01(intensity_ * decay) : 0.0f;
    }
private:
    float cycle_ = 4.0f;
    float intensity_ = 1.0f;
};

class TimeSwell : public IPattern {
public:
    const PatternMeta& meta() const override {
        static const ParamMeta p[] = {
            {"period_s","Period (s)",ParamType::FLOAT,2,20,6,nullptr},
            {"intensity","Intensity",ParamType::FLOAT,0,1,0.8f,nullptr},
        };
        static const PatternMeta m{
            "TimeSwell","time","time,ambient,swell","Slow breathing swell over a long window.",
            p,2,false,false,
        };
        return m;
    }
    bool setParam(const char* id, float v) override {
        v = clampToMeta(meta(), id, v);
        if (!strcmp(id,"period_s")) { period_ = v; return true; }
        if (!strcmp(id,"intensity")) { intensity_ = v; return true; }
        return false;
    }
    float sample(const PatternContext& ctx) override {
        float t = ctx.tMs * 0.001f;
        float v = sinf(t * ((float)M_PI / period_));
        if (v < 0) v = -v; // full-wave breathe
        return clamp01(intensity_ * v);
    }
private:
    float period_ = 6.0f;
    float intensity_ = 0.8f;
};

class LinearFade : public IPattern {
public:
    const PatternMeta& meta() const override {
        static const ParamMeta p[] = {
            {"fade_s","Fade (s)",ParamType::FLOAT,0.5f,10,3,nullptr},
            {"carrier_hz","Carrier Hz",ParamType::FLOAT,5,80,30,nullptr},
            {"intensity","Intensity",ParamType::FLOAT,0,1,1.0f,nullptr},
        };
        static const PatternMeta m{
            "LinearFade","time","time,fade","Starts full and fades to zero each cycle.",
            p,3,false,false,
        };
        return m;
    }
    bool setParam(const char* id, float v) override {
        v = clampToMeta(meta(), id, v);
        if (!strcmp(id,"fade_s")) { fade_ = v; return true; }
        if (!strcmp(id,"carrier_hz")) { carrier_ = v; return true; }
        if (!strcmp(id,"intensity")) { intensity_ = v; return true; }
        return false;
    }
    float sample(const PatternContext& ctx) override {
        float t = ctx.tMs * 0.001f;
        float env = 1.0f - fmodf(t, fade_) / fade_;
        if (env < 0) env = 0;
        float car = 0.5f + 0.5f * sinf(t * carrier_ * 2.0f * (float)M_PI);
        return clamp01(intensity_ * env * car);
    }
private:
    float fade_ = 3.0f;
    float carrier_ = 30.0f;
    float intensity_ = 1.0f;
};

class DeceleratingPulse : public IPattern {
public:
    const PatternMeta& meta() const override {
        static const ParamMeta p[] = {
            {"cycle_s","Cycle (s)",ParamType::FLOAT,1,10,4,nullptr},
            {"intensity","Intensity",ParamType::FLOAT,0,1,1.0f,nullptr},
        };
        static const PatternMeta m{
            "DeceleratingPulse","time","time,decel","Pulse rate slows across each cycle.",
            p,2,false,false,
        };
        return m;
    }
    bool setParam(const char* id, float v) override {
        v = clampToMeta(meta(), id, v);
        if (!strcmp(id,"cycle_s")) { cycle_ = v; return true; }
        if (!strcmp(id,"intensity")) { intensity_ = v; return true; }
        return false;
    }
    float sample(const PatternContext& ctx) override {
        float t = ctx.tMs * 0.001f;
        float c = fmodf(t, cycle_);
        float rate = 1.0f + (3.0f * (1.0f - c / cycle_));
        return sinf(t * rate * 5.0f) > 0.5f ? intensity_ : 0.0f;
    }
private:
    float cycle_ = 4.0f;
    float intensity_ = 1.0f;
};

class DopplerSweep : public IPattern {
public:
    const PatternMeta& meta() const override {
        static const ParamMeta p[] = {
            {"cycle_s","Cycle (s)",ParamType::FLOAT,1,8,3,nullptr},
            {"intensity","Intensity",ParamType::FLOAT,0,1,1.0f,nullptr},
        };
        static const PatternMeta m{
            "DopplerSweep","time","time,doppler","Passing-source freq + volume shift.",
            p,2,false,false,
        };
        return m;
    }
    bool setParam(const char* id, float v) override {
        v = clampToMeta(meta(), id, v);
        if (!strcmp(id,"cycle_s")) { cycle_ = v; return true; }
        if (!strcmp(id,"intensity")) { intensity_ = v; return true; }
        return false;
    }
    float sample(const PatternContext& ctx) override {
        float t = ctx.tMs * 0.001f;
        float c = fmodf(t, cycle_) - cycle_ * 0.5f;
        float volume = 1.0f / (1.0f + c * c * 4.0f);
        float freq = 150.0f - c * 80.0f;
        float v = sinf(t * freq * 0.1f) * volume;
        if (v < 0) v = -v;
        return clamp01(intensity_ * v);
    }
private:
    float cycle_ = 3.0f;
    float intensity_ = 1.0f;
};

class FibonacciBeat : public IPattern {
public:
    const PatternMeta& meta() const override {
        static const ParamMeta p[] = {
            {"cycle_s","Cycle (s)",ParamType::FLOAT,2,12,5,nullptr},
            {"hit_s","Hit (s)",ParamType::FLOAT,0.02f,0.3f,0.1f,nullptr},
            {"intensity","Intensity",ParamType::FLOAT,0,1,1.0f,nullptr},
        };
        static const PatternMeta m{
            "FibonacciBeat","time","time,rhythm,fibonacci","Hits spaced by Fibonacci intervals.",
            p,3,false,false,
        };
        return m;
    }
    bool setParam(const char* id, float v) override {
        v = clampToMeta(meta(), id, v);
        if (!strcmp(id,"cycle_s")) { cycle_ = v; return true; }
        if (!strcmp(id,"hit_s")) { hit_ = v; return true; }
        if (!strcmp(id,"intensity")) { intensity_ = v; return true; }
        return false;
    }
    float sample(const PatternContext& ctx) override {
        // Relative marks at 0, 0.2, 0.5, 1.0, 2.1, 3.4 inside a 5s reference, scaled to cycle_.
        static const float marks[] = {0.0f, 0.2f, 0.5f, 1.0f, 2.1f, 3.4f};
        const float scale = cycle_ / 5.0f;
        float c = fmodf(ctx.tMs * 0.001f, cycle_);
        for (float m : marks) {
            float at = m * scale;
            if (c >= at && c < at + hit_) return intensity_;
        }
        return 0.0f;
    }
private:
    float cycle_ = 5.0f;
    float hit_ = 0.1f;
    float intensity_ = 1.0f;
};

class SawTremolo : public IPattern {
public:
    const PatternMeta& meta() const override {
        static const ParamMeta p[] = {
            {"carrier_hz","Carrier Hz",ParamType::FLOAT,10,120,80,nullptr},
            {"mod_s","Mod period (s)",ParamType::FLOAT,0.2f,8,2,nullptr},
            {"intensity","Intensity",ParamType::FLOAT,0,1,1.0f,nullptr},
        };
        static const PatternMeta m{
            "SawTremolo","time","time,am,tremolo","Fast carrier AM'd by a slow saw.",
            p,3,false,false,
        };
        return m;
    }
    bool setParam(const char* id, float v) override {
        v = clampToMeta(meta(), id, v);
        if (!strcmp(id,"carrier_hz")) { carrier_ = v; return true; }
        if (!strcmp(id,"mod_s")) { mod_ = v; return true; }
        if (!strcmp(id,"intensity")) { intensity_ = v; return true; }
        return false;
    }
    float sample(const PatternContext& ctx) override {
        float t = ctx.tMs * 0.001f;
        float car = 0.5f + 0.5f * sinf(t * carrier_ * 2.0f * (float)M_PI);
        float modulator = fmodf(t, mod_) / mod_;
        return clamp01(intensity_ * car * modulator);
    }
private:
    float carrier_ = 80.0f;
    float mod_ = 2.0f;
    float intensity_ = 1.0f;
};

} // namespace haxel::patterns::builtin
