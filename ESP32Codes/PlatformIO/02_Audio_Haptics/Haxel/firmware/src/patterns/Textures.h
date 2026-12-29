#pragma once
#include "PatternMath.h"

namespace haxel::patterns::builtin {

class AmbientHum : public IPattern {
public:
    const PatternMeta& meta() const override {
        static const ParamMeta p[] = {
            {"intensity","Intensity",ParamType::FLOAT,0,1,0.45f,nullptr},
        };
        static const PatternMeta m{
            "AmbientHum","ambient","ambient,gentle","Gentle low-intensity background pulse.",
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
        return clamp01(intensity_ * (0.3f + 0.15f * sinf(t * 12.0f)));
    }
private:
    float intensity_ = 0.45f;
};

class ModRumble : public IPattern {
public:
    const PatternMeta& meta() const override {
        static const ParamMeta p[] = {
            {"intensity","Intensity",ParamType::FLOAT,0,1,0.8f,nullptr},
        };
        static const PatternMeta m{
            "ModRumble","alert","alert,am","AM high-speed buzz.",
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
        float env = 0.5f + 0.5f * sinf(t * 3.0f);
        float car = 0.5f + 0.5f * sinf(t * 60.0f);
        return clamp01(intensity_ * env * car);
    }
private:
    float intensity_ = 0.8f;
};

class ChaosWave : public IPattern {
public:
    const PatternMeta& meta() const override {
        static const ParamMeta p[] = {
            {"intensity","Intensity",ParamType::FLOAT,0,1,0.9f,nullptr},
            {"density","Density",ParamType::FLOAT,0.1f,1.0f,0.55f,nullptr},
        };
        static const PatternMeta m{
            "ChaosWave","pulse","pulse,noise","Semi-random tactile noise impulses.",
            p,2,false,false,
        };
        return m;
    }
    bool setParam(const char* id, float v) override {
        v = clampToMeta(meta(), id, v);
        if (!strcmp(id,"intensity")) { intensity_ = v; return true; }
        if (!strcmp(id,"density"))   { density_ = v;   return true; }
        return false;
    }
    float sample(const PatternContext& ctx) override {
        // Cheap hash of time for glittery impulses.
        uint32_t h = (uint32_t)(ctx.tMs * 15.0f);
        h ^= h << 13; h ^= h >> 17; h ^= h << 5;
        float n = (float)(h & 0xFFFF) / 65535.0f;
        float v = n * 2.0f - (1.0f - density_);
        if (v < 0) v = 0;
        return clamp01(intensity_ * v);
    }
private:
    float intensity_ = 0.9f;
    float density_ = 0.55f;
};

class Metronome : public IPattern {
public:
    const PatternMeta& meta() const override {
        static const ParamMeta p[] = {
            {"bpm","BPM",ParamType::FLOAT,40,240,60,nullptr},
            {"width_ms","Width",ParamType::FLOAT,5,80,40,nullptr},
            {"intensity","Intensity",ParamType::FLOAT,0,1,1.0f,nullptr},
        };
        static const PatternMeta m{
            "Metronome","rhythm","rhythm,tempo","Precise BPM click.",
            p,3,false,false,
        };
        return m;
    }
    bool setParam(const char* id, float v) override {
        v = clampToMeta(meta(), id, v);
        if (!strcmp(id,"bpm")) { bpm_ = v; return true; }
        if (!strcmp(id,"width_ms")) { width_ = v; return true; }
        if (!strcmp(id,"intensity")) { intensity_ = v; return true; }
        return false;
    }
    float sample(const PatternContext& ctx) override {
        float period = 60000.0f / bpm_;
        float t = (float)fmod(ctx.tMs, (double)period);
        return t < width_ ? intensity_ : 0.0f;
    }
private:
    float bpm_ = 60.0f;
    float width_ = 40.0f;
    float intensity_ = 1.0f;
};

class Cascade : public IPattern {
public:
    const PatternMeta& meta() const override {
        static const ParamMeta p[] = {
            {"period_ms","Period",ParamType::FLOAT,200,4000,1200,nullptr},
            {"intensity","Intensity",ParamType::FLOAT,0,1,0.85f,nullptr},
        };
        static const PatternMeta m{
            "Cascade","rhythm","rhythm,multi,spatial","Phase-offset envelope across channels.",
            p,2,true,false,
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
        float phase = (float)ctx.channelIndex * 0.25f; // 90° steps for up to 4 ch
        float ph = (float)fmod(ctx.tMs / (double)period_ + (double)phase, 1.0);
        float v = 0.5f + 0.5f * sinf(ph * 2.0f * (float)M_PI);
        return clamp01(intensity_ * v);
    }
private:
    float period_ = 1200.0f;
    float intensity_ = 0.85f;
};

class External : public IPattern {
public:
    const PatternMeta& meta() const override {
        static const PatternMeta m{
            "External","reactive","reactive,api","Plays values pushed via /ws external messages.",
            nullptr, 0, true, false,
        };
        return m;
    }
    float sample(const PatternContext& ctx) override {
        if (!ctx.externalValues) return 0.0f;
        return clamp01(ctx.externalValues[ctx.channelIndex]);
    }
};

} // namespace haxel::patterns::builtin
