#include "patterns/Patterns.h"
#include <cassert>
#include <cstdio>

int main() {
    using namespace haxel;
    auto& registry = core::PatternRegistry::instance();
    patterns::registerAll(registry);
    patterns::registerAll(registry); // Boot registration is idempotent.
    const char* ids[] = {
        "Sine",
        "Pulse",
        "Breath",
        "Heartbeat",
        "Rumble",
        "Tap",
        "Ramp",
        "Staccato",
        "Ocean",
        "Triangle",
        "Throb",
        "Click",
        "DoubleTap",
        "SOS",
        "EngineRev",
        "Crescendo",
        "Lighthouse",
        "AmbientHum",
        "ModRumble",
        "ChaosWave",
        "Metronome",
        "Cascade",
        "AcceleratingBuzz",
        "BouncingDecay",
        "TimeSwell",
        "LinearFade",
        "DeceleratingPulse",
        "DopplerSweep",
        "FibonacciBeat",
        "SawTremolo",
        "EnvelopeFollow",
        "BassPunch",
        "SpectrumPulse",
        "BeatSync",
        "TrebleSpark",
        "MidPresence",
        "External",
    };
    // Captured before splitting Patterns.cpp. Allow small host libm differences.
    const int ticks[] = {0, 3, 7, 11, 22, 47};
    const float expected[][6] = {
        {0.34999999f, 0.57478845f, 0.69944054f, 0.54307598f, 0.027918862f, 0.00083561242f},
        {1.0000000f, 1.0000000f, 0.0000000f, 0.0000000f, 0.0000000f, 1.0000000f},
        {0.0000000f, 0.0045485794f, 0.024486799f, 0.059248444f, 0.21359129f, 0.57513893f},
        {1.0000000f, 0.16931404f, 0.70997971f, 0.0000000f, 0.0000000f, 0.31432307f},
        {0.027812539f, 0.13417371f, 0.22470294f, 0.23736000f, 0.41923836f, 0.34037677f},
        {0.0000000f, 0.076153822f, 0.0018827908f, 0.000046549216f, 0.86070800f, 0.037816867f},
        {0.0000000f, 0.088800006f, 0.20720001f, 0.32560000f, 0.65120000f, 0.59120005f},
        {1.0000000f, 0.0000000f, 1.0000000f, 0.0000000f, 0.0000000f, 0.0000000f},
        {0.33665237f, 0.36921972f, 0.38043553f, 0.35893425f, 0.25722685f, 0.11666428f},
        {0.0000000f, 0.17760001f, 0.41440001f, 0.65120000f, 0.29760000f, 0.41759998f},
        {0.17500000f, 0.34568343f, 0.40884295f, 0.096719719f, 0.20130374f, 0.25179213f},
        {1.0000000f, 0.0000000f, 0.0000000f, 0.0000000f, 0.0000000f, 0.0000000f},
        {1.0000000f, 0.0000000f, 0.0000000f, 0.0000000f, 0.0000000f, 1.0000000f},
        {1.0000000f, 0.0000000f, 1.0000000f, 1.0000000f, 1.0000000f, 1.0000000f},
        {0.34000000f, 0.74641943f, 0.63651854f, 0.76716495f, 0.13272853f, 0.13391462f},
        {0.0000000f, 0.061666668f, 0.14388889f, 0.22611111f, 0.45222223f, 0.96611112f},
        {0.0000000f, 0.000020395524f, 0.0029097337f, 0.035003308f, 0.68250805f, 0.018480167f},
        {0.13500001f, 0.20058459f, 0.13726707f, 0.068491511f, 0.11228472f, 0.19584908f},
        {0.20000000f, 0.36302388f, 0.39710635f, 0.13424429f, 0.0034652001f, 0.0094978111f},
        {0.0000000f, 1.0000000f, 0.18736437f, 1.0000000f, 0.97602987f, 0.86665940f},
        {1.0000000f, 0.0000000f, 0.0000000f, 0.0000000f, 0.0000000f, 0.0000000f},
        {0.42500001f, 0.069781810f, 0.33446202f, 0.65084440f, 0.80763555f, 0.82850581f},
        {0.50000000f, 0.98855466f, 0.14481369f, 0.94555712f, 0.78200281f, 0.80946803f},
        {1.0000000f, 0.0000000f, 0.0000000f, 0.0000000f, 0.79649997f, 0.0000000f},
        {0.0000000f, 0.046469405f, 0.10815745f, 0.16919632f, 0.33073786f, 0.63186723f},
        {0.50000000f, 0.90344149f, 0.0036023120f, 0.85075653f, 0.53984934f, 0.39433867f},
        {0.0000000f, 1.0000000f, 0.0000000f, 1.0000000f, 1.0000000f, 0.0000000f},
        {0.0000000f, 0.027619986f, 0.024063546f, 0.040972091f, 0.28603843f, 0.56600839f},
        {1.0000000f, 0.0000000f, 1.0000000f, 0.0000000f, 0.0000000f, 0.0000000f},
        {0.0000000f, 0.0087539703f, 0.0011468133f, 0.064292662f, 0.34280744f, 0.73238265f},
        {0.0000000f, 0.90000004f, 1.0000000f, 0.30000001f, 0.60000002f, 1.0000000f},
        {0.0000000f, 1.0000000f, 1.0000000f, 1.0000000f, 1.0000000f, 1.0000000f},
        {0.0000000f, 1.0000000f, 1.0000000f, 0.34999996f, 0.69999993f, 1.0000000f},
        {0.0000000f, 0.0000000f, 0.99000001f, 0.95099008f, 0.98010004f, 0.94148016f},
        {0.0000000f, 1.0000000f, 1.0000000f, 0.40000007f, 0.80000013f, 1.0000000f},
        {0.0000000f, 1.0000000f, 1.0000000f, 0.35000002f, 0.70000005f, 1.0000000f},
        {0.20000000f, 0.80000001f, 0.80000001f, 0.80000001f, 0.60000002f, 0.80000001f},
    };
    assert(registry.size() == sizeof(ids) / sizeof(*ids));
    assert(!registry.at(registry.size()));
    assert(registry.find("sInE") == registry.at(0));
    float external[] = {0.2f, 0.4f, 0.6f, 0.8f, 0, 0, 0, 0};
    core::PatternContext ctx;
    ctx.externalValues = external;
    for (size_t i = 0; i < registry.size(); ++i) {
        auto* pattern = registry.at(i);
        assert(pattern == registry.find(ids[i]));
        assert(strcmp(pattern->id(), ids[i]) == 0);
        for (int tick = 0; tick < 48; ++tick) {
            ctx.tMs = tick * 37;
            ctx.channelIndex = tick % 4;
            ctx.audio.valid = tick >= 3;
            ctx.audio.rms = (tick % 10) * 0.1f;
            ctx.audio.onset = tick % 7 == 0;
            for (float& band : ctx.audio.mags) {
                band = ctx.audio.rms;
            }
            const float value = pattern->sample(ctx);
            assert(std::isfinite(value) && value >= 0 && value <= 1);
            for (size_t j = 0; j < 6; ++j) {
                if (tick == ticks[j]) {
                    assert(std::fabs(value - expected[i][j]) < 0.0001f);
                }
            }
        }
    }
    for (const char* name : {"Sine", "Triangle", "Cascade", "Throb", "AmbientHum"}) {
        auto* pattern = registry.find(name);
        assert(!pattern->setParam(nullptr, 1));
        assert(!pattern->setParam("missing", 1));
        assert(pattern->setParam("intensity", -1));
        assert(pattern->sample(ctx) == 0.0f);
    }
    assert(registry.find("Sine")->setParam("period_ms", 0));
    assert(!registry.find("Throb")->setParam("period_ms", 100));
}
