#include "../virtual-esp32/UptimeClock.h"
#include <LeaderEngine.h>
#include <FollowerLink.h>
#include <PiezoChange.h>
#include <cstdio>
#include <initializer_list>

int main() {
    constexpr uint64_t dayMs = 86400000;
    constexpr uint64_t wrapMs = 1ULL << 32;
    virtualEsp::UptimeClock clock;
    PiezoChange piezo;
    LeaderEngine leader;
    Config config;
    config.transientThreshold = 0.5f;
    HapticMessage packet{};
    int32_t samples[128]{};
    for (int i = 0; i < 128; ++i) {
        samples[i] = i % 2 ? 1 << 28 : -(1 << 28);
    }
    float envelope[MAX_CHANNELS]{};
    config.bassPattern = 1;
    for (unsigned epoch = 1; epoch <= 8; ++epoch) {
        clock.advanceTo(epoch * wrapMs - 80);
        assert(!leader.transient(clock.uptimeMs));
        assert(leader.process(samples, 128, clock.uptimeMs, config, packet));
        assert(leader.transient(clock.uptimeMs + 149));
        assert(!leader.transient(clock.uptimeMs + 150));
        FollowerFrame frame{packet, clock.uptimeMs};
        assert(piezo.due(clock.millis32()));
        assert(piezo.changed(100)); // This transmission is dropped.
        clock.advance(99);
        assert(!piezo.due(clock.millis32()));
        clock.advance(1);
        assert(piezo.due(clock.millis32()));
        assert(!piezo.changed(100));
        for (int channel : {0, 3}) {
            auto& level = envelope[channel];
            assert(frame.command(channel, frame.receivedMs + 499, level).dayTonPattern == 1);
            assert(level > 0);
            assert(!frame.command(channel, frame.receivedMs + 500, level).mode);
            assert(level == 0);
        }
        clock.advance(epoch == 8 ? dayMs : 30 * dayMs);
        for (int channel : {0, 3}) {
            auto& level = envelope[channel];
            assert(!frame.command(channel, clock.uptimeMs, level).dayTonPattern);
            assert(level == 0);
        }
        assert(piezo.due(clock.millis32()) && piezo.changed(0));
        frame.receivedMs = clock.uptimeMs;
        for (int channel : {0, 3}) {
            auto& level = envelope[channel];
            assert(frame.command(channel, clock.uptimeMs, level).mode && level > 0);
        }
        // Even the same low 32 bits must never resurrect a stale packet.
        assert(!frame.command(0, clock.uptimeMs + wrapMs, envelope[0]).mode);
    }
    clock.advanceTo(400 * dayMs);
    assert(!leader.transient(clock.uptimeMs));
    assert(piezo.due(clock.millis32()));
    puts("Radio soak: 400 days, 8 wraps, stale effects suppressed, fresh commands resumed");
}
