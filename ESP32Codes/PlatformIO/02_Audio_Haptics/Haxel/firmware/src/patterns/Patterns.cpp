#include "Patterns.h"
#include "Rhythm.h"
#include "AudioReactive.h"
#include "Alerts.h"
#include "Textures.h"
#include "Evolving.h"

namespace haxel::patterns {
namespace {
using namespace builtin;

// Each built-in retains its parameter state for the lifetime of the device.
template<class T>
T instance;

core::IPattern* const catalog[] = {
    &instance<Sine>,
    &instance<Pulse>,
    &instance<Breath>,
    &instance<Heartbeat>,
    &instance<Rumble>,
    &instance<Tap>,
    &instance<Ramp>,
    &instance<Staccato>,
    &instance<Ocean>,
    &instance<Triangle>,
    &instance<Throb>,
    &instance<Click>,
    &instance<DoubleTap>,
    &instance<SOS>,
    &instance<EngineRev>,
    &instance<Crescendo>,
    &instance<Lighthouse>,
    &instance<AmbientHum>,
    &instance<ModRumble>,
    &instance<ChaosWave>,
    &instance<Metronome>,
    &instance<Cascade>,
    &instance<AcceleratingBuzz>,
    &instance<BouncingDecay>,
    &instance<TimeSwell>,
    &instance<LinearFade>,
    &instance<DeceleratingPulse>,
    &instance<DopplerSweep>,
    &instance<FibonacciBeat>,
    &instance<SawTremolo>,
    &instance<EnvelopeFollow>,
    &instance<BassPunch>,
    &instance<SpectrumPulse>,
    &instance<BeatSync>,
    &instance<TrebleSpark>,
    &instance<MidPresence>,
    &instance<External>,
};
}

void registerAll(core::PatternRegistry& reg) {
    for (auto* pattern : catalog) {
        reg.registerPattern(pattern);
    }
}

} // namespace haxel::patterns
