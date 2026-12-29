#pragma once
#include "PatternMath.h"

namespace haxel::patterns::builtin {

class Sine : public IPattern {
public:
    const PatternMeta& meta() const override {
        static const ParamMeta p[] = {
            {"period_ms","Period",ParamType::FLOAT,50,5000,1000,nullptr},
            {"intensity","Intensity",ParamType::FLOAT,0,1,0.7f,nullptr},
        };
        static const PatternMeta m{
            "Sine","pulse","pulse,lra-friendly","Smooth single sine LFO.",
            p, 2, false, false,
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
        float w = 2.0f * (float)M_PI * ctx.tMs / period_;
        return clamp01(intensity_ * (0.5f + 0.5f * sinf(w)));
    }
private:
    float period_ = 1000.0f;
    float intensity_ = 0.7f;
};

class Pulse : public IPattern {
public:
    const PatternMeta& meta() const override {
        static const ParamMeta p[] = {
            {"period_ms","Period",ParamType::FLOAT,50,5000,500,nullptr},
            {"duty","Duty",ParamType::FLOAT,0.05f,0.95f,0.5f,nullptr},
            {"intensity","Intensity",ParamType::FLOAT,0,1,1,nullptr},
        };
        static const PatternMeta m{
            "Pulse","pulse","pulse","Square pulse with adjustable duty.",
            p, 3, false, false,
        };
        return m;
    }
    bool setParam(const char* id, float v) override {
        v = clampToMeta(meta(), id, v);
        if (!strcmp(id,"period_ms")) { period_ = v; return true; }
        if (!strcmp(id,"duty"))      { duty_ = v;   return true; }
        if (!strcmp(id,"intensity")) { intensity_ = v; return true; }
        return false;
    }
    float sample(const PatternContext& ctx) override {
        float ph = (float)fmod(ctx.tMs, (double)period_) / period_;
        return ph < duty_ ? intensity_ : 0.0f;
    }
private:
    float period_ = 500.0f;
    float duty_ = 0.5f;
    float intensity_ = 1.0f;
};

class Breath : public IPattern {
public:
    const PatternMeta& meta() const override {
        static const ParamMeta p[] = {
            {"period_ms","Period",ParamType::FLOAT,1000,10000,4000,nullptr},
            {"intensity","Intensity",ParamType::FLOAT,0,1,0.6f,nullptr},
        };
        static const PatternMeta m{
            "Breath","pulse","pulse,ambient,lra-friendly","Slow inhale/exhale.",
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
        // Eased half-sine, fuller exhale than inhale for that "letting go" feel.
        float v = ph < 0.5f
                      ? 0.5f - 0.5f * cosf(ph * 2.0f * (float)M_PI)
                      : 0.5f + 0.5f * cosf((ph - 0.5f) * 2.0f * (float)M_PI);
        return clamp01(intensity_ * v);
    }
private:
    float period_ = 4000.0f;
    float intensity_ = 0.6f;
};

class Heartbeat : public IPattern {
public:
    const PatternMeta& meta() const override {
        static const ParamMeta p[] = {
            {"bpm","BPM",ParamType::FLOAT,30,180,72,nullptr},
            {"intensity","Intensity",ParamType::FLOAT,0,1,1.0f,nullptr},
        };
        static const PatternMeta m{
            "Heartbeat","pulse","pulse,iconic","Lub-dub heartbeat.",p,2,false,false,
        };
        return m;
    }
    bool setParam(const char* id, float v) override {
        v = clampToMeta(meta(), id, v);
        if (!strcmp(id,"bpm")) { bpm_ = v; return true; }
        if (!strcmp(id,"intensity")) { intensity_ = v; return true; }
        return false;
    }
    float sample(const PatternContext& ctx) override {
        float period = 60000.0f / bpm_;
        float t = (float)fmod(ctx.tMs, (double)period);
        // Instant attack + exponential decay per beat (like Tap). The old
        // 80 ms haversine bumps ramped too gently for ERM rotors to spin up,
        // so the pattern produced output the motor never turned into motion.
        // Beat widths scale with BPM; hard cutoff keeps true silence between
        // beats so the startup floor doesn't hold the motor at a constant hum.
        float lub = expf(-t / (period * 0.075f));
        float dubStart = period * 0.30f;
        float dub = t >= dubStart
                        ? 0.85f * expf(-(t - dubStart) / (period * 0.06f))
                        : 0.0f;
        float v = lub > dub ? lub : dub;
        if (v < 0.05f) v = 0.0f;
        return clamp01(intensity_ * v);
    }
private:
    float bpm_ = 72.0f;
    float intensity_ = 1.0f;
};

class Rumble : public IPattern {
public:
    const PatternMeta& meta() const override {
        static const ParamMeta p[] = {
            {"intensity","Intensity",ParamType::FLOAT,0,1,0.7f,nullptr},
            {"smoothing","Smoothing",ParamType::FLOAT,0,0.99f,0.85f,nullptr},
        };
        static const PatternMeta m{
            "Rumble","pulse","pulse,game,controller","Low-freq random rumble like a game controller.",
            p,2,false,false,
        };
        return m;
    }
    bool setParam(const char* id, float v) override {
        v = clampToMeta(meta(), id, v);
        if (!strcmp(id,"intensity")) { intensity_ = v; return true; }
        if (!strcmp(id,"smoothing")) { smoothing_ = v; return true; }
        return false;
    }
    float sample(const PatternContext& ctx) override {
        if (ctx.tMs != lastSampleMs_) {
            lastSampleMs_ = ctx.tMs;
            // Simple LFSR pseudo-random, smoothed for low-freq rumble feel.
            lfsr_ ^= lfsr_ << 13; lfsr_ ^= lfsr_ >> 17; lfsr_ ^= lfsr_ << 5;
            float raw = (float)(lfsr_ & 0xFFFF) / 65535.0f;
            smoothed_ = smoothing_ * smoothed_ + (1.0f - smoothing_) * raw;
        }
        return clamp01(smoothed_ * intensity_);
    }
private:
    float intensity_ = 0.7f;
    float smoothing_ = 0.85f;
    uint32_t lfsr_ = 0xACE1u;
    float smoothed_ = 0.0f;
    double lastSampleMs_ = -1.0;
};

class Tap : public IPattern {
public:
    const PatternMeta& meta() const override {
        static const ParamMeta p[] = {
            {"period_ms","Period",ParamType::FLOAT,100,5000,800,nullptr},
            {"attack_ms","Attack",ParamType::FLOAT,1,100,8,nullptr},
            {"decay_ms","Decay",ParamType::FLOAT,10,500,120,nullptr},
            {"intensity","Intensity",ParamType::FLOAT,0,1,1.0f,nullptr},
        };
        static const PatternMeta m{
            "Tap","pulse","pulse,sharp,click","Sharp tap with fast attack + exponential decay.",
            p,4,false,false,
        };
        return m;
    }
    bool setParam(const char* id, float v) override {
        v = clampToMeta(meta(), id, v);
        if (!strcmp(id,"period_ms")) { period_ = v; return true; }
        if (!strcmp(id,"attack_ms")) { attack_ = v; return true; }
        if (!strcmp(id,"decay_ms"))  { decay_ = v;  return true; }
        if (!strcmp(id,"intensity")) { intensity_ = v; return true; }
        return false;
    }
    float sample(const PatternContext& ctx) override {
        float t = (float)fmod(ctx.tMs, (double)period_);
        if (t < attack_) return intensity_ * (t / attack_);
        float elapsed = t - attack_;
        if (elapsed < decay_ * 5.0f) {
            return intensity_ * expf(-3.0f * elapsed / decay_);
        }
        return 0.0f;
    }
private:
    float period_ = 800.0f;
    float attack_ = 8.0f;
    float decay_ = 120.0f;
    float intensity_ = 1.0f;
};

class Ramp : public IPattern {
public:
    const PatternMeta& meta() const override {
        static const ParamMeta p[] = {
            {"period_ms","Period",ParamType::FLOAT,100,5000,1000,nullptr},
            {"intensity","Intensity",ParamType::FLOAT,0,1,0.8f,nullptr},
        };
        static const PatternMeta m{
            "Ramp","pulse","pulse,sawtooth,linear","Linear sawtooth ramp up, instant drop.",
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
    float period_ = 1000.0f;
    float intensity_ = 0.8f;
};

class Staccato : public IPattern {
public:
    const PatternMeta& meta() const override {
        static const ParamMeta p[] = {
            {"hits","Hits",ParamType::FLOAT,1,8,3,nullptr},
            {"gap_ms","Gap",ParamType::FLOAT,30,500,80,nullptr},
            {"hit_ms","Hit duration",ParamType::FLOAT,10,200,40,nullptr},
            {"pause_ms","Pause after burst",ParamType::FLOAT,200,3000,600,nullptr},
            {"intensity","Intensity",ParamType::FLOAT,0,1,1.0f,nullptr},
        };
        static const PatternMeta m{
            "Staccato","pulse","pulse,burst,rapid","Rapid-fire short bursts with pause.",
            p,5,false,false,
        };
        return m;
    }
    bool setParam(const char* id, float v) override {
        v = clampToMeta(meta(), id, v);
        if (!strcmp(id,"hits"))     { hits_ = (int)v; return true; }
        if (!strcmp(id,"gap_ms"))   { gap_ = v;  return true; }
        if (!strcmp(id,"hit_ms"))   { hit_ = v;  return true; }
        if (!strcmp(id,"pause_ms")) { pause_ = v; return true; }
        if (!strcmp(id,"intensity")) { intensity_ = v; return true; }
        return false;
    }
    float sample(const PatternContext& ctx) override {
        float burstLen = hits_ * hit_ + (hits_ - 1) * gap_;
        float totalPeriod = burstLen + pause_;
        float t = (float)fmod(ctx.tMs, (double)totalPeriod);
        if (t >= burstLen) return 0.0f;
        // Which hit are we in?
        float slot = hit_ + gap_;
        int hitIdx = (int)(t / slot);
        float inSlot = fmodf(t, slot);
        if (hitIdx < hits_ && inSlot < hit_) {
            return intensity_;
        }
        return 0.0f;
    }
private:
    int   hits_ = 3;
    float gap_ = 80.0f;
    float hit_ = 40.0f;
    float pause_ = 600.0f;
    float intensity_ = 1.0f;
};

class Ocean : public IPattern {
public:
    const PatternMeta& meta() const override {
        static const ParamMeta p[] = {
            {"intensity","Intensity",ParamType::FLOAT,0,1,0.5f,nullptr},
            {"speed","Speed",ParamType::FLOAT,0.2f,3.0f,1.0f,nullptr},
        };
        static const PatternMeta m{
            "Ocean","pulse","pulse,ambient,organic,calm","Layered sine waves like ocean surf.",
            p,2,false,false,
        };
        return m;
    }
    bool setParam(const char* id, float v) override {
        v = clampToMeta(meta(), id, v);
        if (!strcmp(id,"intensity")) { intensity_ = v; return true; }
        if (!strcmp(id,"speed"))     { speed_ = v;     return true; }
        return false;
    }
    float sample(const PatternContext& ctx) override {
        float t = ctx.tMs * speed_;
        // Three layered waves at different frequencies for organic feel.
        float w1 = 0.5f + 0.5f * sinf(t * 0.0004f * 2.0f * (float)M_PI);
        float w2 = 0.5f + 0.5f * sinf(t * 0.00071f * 2.0f * (float)M_PI + 1.2f);
        float w3 = 0.5f + 0.5f * sinf(t * 0.00019f * 2.0f * (float)M_PI + 2.8f);
        float combined = w1 * 0.5f + w2 * 0.3f + w3 * 0.2f;
        return clamp01(intensity_ * combined);
    }
private:
    float intensity_ = 0.5f;
    float speed_ = 1.0f;
};

} // namespace haxel::patterns::builtin
