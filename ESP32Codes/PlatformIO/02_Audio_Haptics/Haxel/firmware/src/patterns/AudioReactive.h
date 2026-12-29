#pragma once
#include "PatternMath.h"

namespace haxel::patterns::builtin {

class EnvelopeFollow : public IPattern {
public:
    const PatternMeta& meta() const override {
        static const ParamMeta p[] = {
            {"gain","Gain",ParamType::FLOAT,0,10,3.0f,nullptr},
            {"gate","Gate (0..1)",ParamType::FLOAT,0,1,0.04f,nullptr},
        };
        static const PatternMeta m{
            "EnvelopeFollow","music","reactive,music","Maps RMS envelope to intensity.",
            p,2,false,true,
        };
        return m;
    }
    bool setParam(const char* id, float v) override {
        v = clampToMeta(meta(), id, v);
        if (!strcmp(id,"gain")) { gain_ = v; return true; }
        if (!strcmp(id,"gate")) { gate_ = v; return true; }
        return false;
    }
    float sample(const PatternContext& ctx) override {
        if (!ctx.audio.valid) return 0.0f;
        float v = ctx.audio.rms * gain_;
        if (v < gate_) return 0.0f;
        return clamp01(v);
    }
private:
    float gain_ = 3.0f;
    float gate_ = 0.04f;
};

class BassPunch : public IPattern {
public:
    const PatternMeta& meta() const override {
        static const ParamMeta p[] = {
            {"gain","Gain",ParamType::FLOAT,0,10,4.0f,nullptr},
            {"release_ms","Release",ParamType::FLOAT,30,1000,180,nullptr},
        };
        static const PatternMeta m{
            "BassPunch","music","reactive,music","Hits hard on kicks.",
            p,2,false,true,
        };
        return m;
    }
    bool setParam(const char* id, float v) override {
        v = clampToMeta(meta(), id, v);
        if (!strcmp(id,"gain")) { gain_ = v; return true; }
        if (!strcmp(id,"release_ms")) { release_ = v; return true; }
        return false;
    }
    float sample(const PatternContext& ctx) override {
        if (!ctx.audio.valid) return 0.0f;
        if (ctx.tMs != lastSampleMs_) {
            lastSampleMs_ = ctx.tMs;
            float bass = 0;
            for (int i = 0; i < 4; ++i) bass += ctx.audio.mags[i];
            bass *= gain_ * 0.25f;
            // Cheap decaying peak hold.
            const float decay = 1.0f / release_;
            peak_ -= decay;
            if (bass > peak_) peak_ = bass;
            if (peak_ < 0.0f) peak_ = 0.0f;
        }
        return clamp01(peak_);
    }
private:
    float gain_ = 4.0f;
    float release_ = 180.0f;
    float peak_ = 0;
    double lastSampleMs_ = -1.0;
};

class SpectrumPulse : public IPattern {
public:
    const PatternMeta& meta() const override {
        static const ParamMeta p[] = {
            {"gain","Gain",ParamType::FLOAT,0,10,3.5f,nullptr},
            {"bass_weight","Bass Weight",ParamType::FLOAT,0,5,2.5f,nullptr},
        };
        static const PatternMeta m{
            "SpectrumPulse","music","reactive,music,spectrum","Weighted FFT spectrum mapped to intensity.",
            p,2,false,true,
        };
        return m;
    }
    bool setParam(const char* id, float v) override {
        v = clampToMeta(meta(), id, v);
        if (!strcmp(id,"gain")) { gain_ = v; return true; }
        if (!strcmp(id,"bass_weight")) { bassW_ = v; return true; }
        return false;
    }
    float sample(const PatternContext& ctx) override {
        if (!ctx.audio.valid) return 0.0f;
        float sum = 0;
        // Bass bands (0-3) weighted heavier for physical punch.
        for (int i = 0; i < 4; ++i)  sum += ctx.audio.mags[i] * bassW_;
        // Mid bands (4-11).
        for (int i = 4; i < 12; ++i) sum += ctx.audio.mags[i] * 1.0f;
        // High bands (12-31) lighter.
        for (int i = 12; i < 32; ++i) sum += ctx.audio.mags[i] * 0.3f;
        sum /= (4.0f * bassW_ + 8.0f + 20.0f * 0.3f);
        return clamp01(sum * gain_);
    }
private:
    float gain_ = 3.5f;
    float bassW_ = 2.5f;
};

class BeatSync : public IPattern {
public:
    const PatternMeta& meta() const override {
        static const ParamMeta p[] = {
            {"threshold","Threshold",ParamType::FLOAT,0,1,0.35f,nullptr},
            {"decay_ms","Decay",ParamType::FLOAT,30,500,100,nullptr},
            {"intensity","Intensity",ParamType::FLOAT,0,1,1.0f,nullptr},
        };
        static const PatternMeta m{
            "BeatSync","music","reactive,music,beat","Fires sharp pulses on detected beats.",
            p,3,false,true,
        };
        return m;
    }
    bool setParam(const char* id, float v) override {
        v = clampToMeta(meta(), id, v);
        if (!strcmp(id,"threshold"))  { threshold_ = v;  return true; }
        if (!strcmp(id,"decay_ms"))   { decay_ = v;      return true; }
        if (!strcmp(id,"intensity"))  { intensity_ = v;   return true; }
        return false;
    }
    float sample(const PatternContext& ctx) override {
        if (!ctx.audio.valid) return 0.0f;
        if (ctx.tMs != lastSampleMs_) {
            lastSampleMs_ = ctx.tMs;
            // Use onset flag from the audio analyzer, or fall back to RMS spike.
            bool beat = ctx.audio.onset || (ctx.audio.rms > threshold_ && ctx.audio.rms > lastRms_ * 1.5f);
            lastRms_ = ctx.audio.rms;
            if (beat) envelope_ = intensity_;
            // Exponential decay.
            float decayFactor = 1.0f / (decay_ * 0.001f);
            envelope_ -= envelope_ * decayFactor * 0.001f; // per-ms tick approx
            if (envelope_ < 0.001f) envelope_ = 0.0f;
        }
        return clamp01(envelope_);
    }
private:
    float threshold_ = 0.35f;
    float decay_ = 100.0f;
    float intensity_ = 1.0f;
    float lastRms_ = 0.0f;
    float envelope_ = 0.0f;
    double lastSampleMs_ = -1.0;
};

class TrebleSpark : public IPattern {
public:
    const PatternMeta& meta() const override {
        static const ParamMeta p[] = {
            {"gain","Gain",ParamType::FLOAT,0,10,4.0f,nullptr},
            {"gate","Gate",ParamType::FLOAT,0,1,0.08f,nullptr},
        };
        static const PatternMeta m{
            "TrebleSpark","music","reactive,music,treble","High-band flutter from FFT.",
            p,2,false,true,
        };
        return m;
    }
    bool setParam(const char* id, float v) override {
        v = clampToMeta(meta(), id, v);
        if (!strcmp(id,"gain")) { gain_ = v; return true; }
        if (!strcmp(id,"gate")) { gate_ = v; return true; }
        return false;
    }
    float sample(const PatternContext& ctx) override {
        if (!ctx.audio.valid) return 0.0f;
        float sum = 0;
        for (int i = 16; i < 32; ++i) sum += ctx.audio.mags[i];
        float v = (sum / 16.0f) * gain_;
        if (v < gate_) return 0.0f;
        return clamp01(v);
    }
private:
    float gain_ = 4.0f;
    float gate_ = 0.08f;
};

class MidPresence : public IPattern {
public:
    const PatternMeta& meta() const override {
        static const ParamMeta p[] = {
            {"gain","Gain",ParamType::FLOAT,0,10,3.5f,nullptr},
            {"gate","Gate",ParamType::FLOAT,0,1,0.05f,nullptr},
        };
        static const PatternMeta m{
            "MidPresence","music","reactive,music,vocal","Mid-band presence / vocal follower.",
            p,2,false,true,
        };
        return m;
    }
    bool setParam(const char* id, float v) override {
        v = clampToMeta(meta(), id, v);
        if (!strcmp(id,"gain")) { gain_ = v; return true; }
        if (!strcmp(id,"gate")) { gate_ = v; return true; }
        return false;
    }
    float sample(const PatternContext& ctx) override {
        if (!ctx.audio.valid) return 0.0f;
        float sum = 0;
        for (int i = 6; i < 16; ++i) sum += ctx.audio.mags[i];
        float v = (sum / 10.0f) * gain_;
        if (v < gate_) return 0.0f;
        return clamp01(v);
    }
private:
    float gain_ = 3.5f;
    float gate_ = 0.05f;
};

} // namespace haxel::patterns::builtin
