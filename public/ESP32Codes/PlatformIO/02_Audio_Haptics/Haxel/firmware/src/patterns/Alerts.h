#pragma once
#include "PatternMath.h"

namespace haxel::patterns::builtin {

class Triangle : public IPattern {
public:
    const PatternMeta& meta() const override {
        static const ParamMeta p[] = {
            {"period_ms","Period",ParamType::FLOAT,50,5000,1000,nullptr},
            {"intensity","Intensity",ParamType::FLOAT,0,1,0.8f,nullptr},
        };
        static const PatternMeta m{
            "Triangle","pulse","pulse,linear","Linear ramp up and down.",
            p,2,false,false,
        };
        return m;
    }
    bool setParam(const char* id, float v) override {
        v = clampToMeta(meta(), id, v);
        if (!strcmp(id,"period_ms")) { period_ = v; return true; }
        if (!strcmp(id,"intensity")) { intensity_ = v; return true; }
        return false;
    }
    float sample(const PatternContext& ctx) override {
        float ph = (float)fmod(ctx.tMs, (double)period_) / period_;
        float tri = ph < 0.5f ? (ph * 2.0f) : (2.0f - ph * 2.0f);
        return clamp01(intensity_ * tri);
    }
private:
    float period_ = 1000.0f;
    float intensity_ = 0.8f;
};

class Throb : public IPattern {
public:
    const PatternMeta& meta() const override {
        static const ParamMeta p[] = {
            {"intensity","Intensity",ParamType::FLOAT,0,1,0.7f,nullptr},
        };
        static const PatternMeta m{
            "Throb","pulse","pulse,ambient,organic","Two layered sines (4 Hz x 0.7 Hz).",
            p,1,false,false,
        };
        return m;
    }
    bool setParam(const char* id, float v) override {
        v = clampToMeta(meta(), id, v);
        if (!strcmp(id,"intensity")) { intensity_ = v; return true; }
        return false;
    }
    float sample(const PatternContext& ctx) override {
        float t = ctx.tMs * 0.001f;
        float v = (0.5f + 0.5f * sinf(t * 4.0f * 2.0f * (float)M_PI)) *
                  (0.5f + 0.5f * sinf(t * 0.7f * 2.0f * (float)M_PI));
        return clamp01(intensity_ * v);
    }
private:
    float intensity_ = 0.7f;
};

class Click : public IPattern {
public:
    const PatternMeta& meta() const override {
        static const ParamMeta p[] = {
            {"period_ms","Period",ParamType::FLOAT,50,5000,500,nullptr},
            {"width_ms","Width",ParamType::FLOAT,2,40,5,nullptr},
            {"intensity","Intensity",ParamType::FLOAT,0,1,1.0f,nullptr},
        };
        static const PatternMeta m{
            "Click","pulse","pulse,sharp,click","Ultra-short spike click.",
            p,3,false,false,
        };
        return m;
    }
    bool setParam(const char* id, float v) override {
        v = clampToMeta(meta(), id, v);
        if (!strcmp(id,"period_ms")) { period_ = v; return true; }
        if (!strcmp(id,"width_ms"))  { width_ = v;  return true; }
        if (!strcmp(id,"intensity")) { intensity_ = v; return true; }
        return false;
    }
    float sample(const PatternContext& ctx) override {
        float t = (float)fmod(ctx.tMs, (double)period_);
        return t < width_ ? intensity_ : 0.0f;
    }
private:
    float period_ = 500.0f;
    float width_ = 5.0f;
    float intensity_ = 1.0f;
};

class DoubleTap : public IPattern {
public:
    const PatternMeta& meta() const override {
        static const ParamMeta p[] = {
            {"period_ms","Period",ParamType::FLOAT,400,4000,1500,nullptr},
            {"intensity","Intensity",ParamType::FLOAT,0,1,1.0f,nullptr},
        };
        static const PatternMeta m{
            "DoubleTap","pulse","pulse,confirm","Tactile confirmation double buzz.",
            p,2,false,false,
        };
        return m;
    }
    bool setParam(const char* id, float v) override {
        v = clampToMeta(meta(), id, v);
        if (!strcmp(id,"period_ms")) { period_ = v; return true; }
        if (!strcmp(id,"intensity")) { intensity_ = v; return true; }
        return false;
    }
    float sample(const PatternContext& ctx) override {
        float t = (float)fmod(ctx.tMs, (double)period_);
        if (t < 80.0f || (t > 160.0f && t < 240.0f)) return intensity_;
        return 0.0f;
    }
private:
    float period_ = 1500.0f;
    float intensity_ = 1.0f;
};

class SOS : public IPattern {
public:
    const PatternMeta& meta() const override {
        static const ParamMeta p[] = {
            {"intensity","Intensity",ParamType::FLOAT,0,1,1.0f,nullptr},
        };
        static const PatternMeta m{
            "SOS","alert","alert,morse","Morse S.O.S. beacon.",
            p,1,false,false,
        };
        return m;
    }
    bool setParam(const char* id, float v) override {
        v = clampToMeta(meta(), id, v);
        if (!strcmp(id,"intensity")) { intensity_ = v; return true; }
        return false;
    }
    float sample(const PatternContext& ctx) override {
        float cycle = fmodf(ctx.tMs * 0.001f, 4.0f);
        auto on = [](float c, float a, float b) { return c >= a && c < b; };
        if (on(cycle,0.0f,0.1f) || on(cycle,0.2f,0.3f) || on(cycle,0.4f,0.5f)) return intensity_;
        if (on(cycle,0.8f,1.1f) || on(cycle,1.2f,1.5f) || on(cycle,1.6f,1.9f)) return intensity_;
        if (on(cycle,2.2f,2.3f) || on(cycle,2.4f,2.5f) || on(cycle,2.6f,2.7f)) return intensity_;
        return 0.0f;
    }
private:
    float intensity_ = 1.0f;
};

class EngineRev : public IPattern {
public:
    const PatternMeta& meta() const override {
        static const ParamMeta p[] = {
            {"intensity","Intensity",ParamType::FLOAT,0,1,0.85f,nullptr},
        };
        static const PatternMeta m{
            "EngineRev","alert","alert,accel","Frequency-modulated acceleration pulse.",
            p,1,false,false,
        };
        return m;
    }
    bool setParam(const char* id, float v) override {
        v = clampToMeta(meta(), id, v);
        if (!strcmp(id,"intensity")) { intensity_ = v; return true; }
        return false;
    }
    float sample(const PatternContext& ctx) override {
        float t = ctx.tMs * 0.001f;
        float sweep = fmodf(t, 2.0f);
        float v = 0.4f + 0.6f * sinf(t * (15.0f + sweep * 45.0f));
        return clamp01(intensity_ * (v < 0 ? -v : v));
    }
private:
    float intensity_ = 0.85f;
};

class Crescendo : public IPattern {
public:
    const PatternMeta& meta() const override {
        static const ParamMeta p[] = {
            {"period_ms","Period",ParamType::FLOAT,200,5000,1800,nullptr},
            {"intensity","Intensity",ParamType::FLOAT,0,1,1.0f,nullptr},
        };
        static const PatternMeta m{
            "Crescendo","rhythm","rhythm,rise","Smooth intensity sweep to maximum.",
            p,2,false,false,
        };
        return m;
    }
    bool setParam(const char* id, float v) override {
        v = clampToMeta(meta(), id, v);
        if (!strcmp(id,"period_ms")) { period_ = v; return true; }
        if (!strcmp(id,"intensity")) { intensity_ = v; return true; }
        return false;
    }
    float sample(const PatternContext& ctx) override {
        float ph = (float)fmod(ctx.tMs, (double)period_) / period_;
        return clamp01(intensity_ * ph);
    }
private:
    float period_ = 1800.0f;
    float intensity_ = 1.0f;
};

class Lighthouse : public IPattern {
public:
    const PatternMeta& meta() const override {
        static const ParamMeta p[] = {
            {"period_ms","Period",ParamType::FLOAT,500,8000,4200,nullptr},
            {"intensity","Intensity",ParamType::FLOAT,0,1,1.0f,nullptr},
        };
        static const PatternMeta m{
            "Lighthouse","ambient","ambient,sweep","Slow sweeping beam with sharp peak.",
            p,2,false,false,
        };
        return m;
    }
    bool setParam(const char* id, float v) override {
        v = clampToMeta(meta(), id, v);
        if (!strcmp(id,"period_ms")) { period_ = v; return true; }
        if (!strcmp(id,"intensity")) { intensity_ = v; return true; }
        return false;
    }
    float sample(const PatternContext& ctx) override {
        float ph = (float)fmod(ctx.tMs, (double)period_) / period_;
        float s = sinf(ph * 2.0f * (float)M_PI);
        if (s < 0) s = 0;
        float peak = powf(s, 6.0f);
        return clamp01(intensity_ * peak);
    }
private:
    float period_ = 4200.0f;
    float intensity_ = 1.0f;
};

} // namespace haxel::patterns::builtin
