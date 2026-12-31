#include "virtual-esp32/UptimeClock.h"
#include "../../PlatformIO/04_Communications/DeafDoorbell/Leader/src/AlertTiming.h"
#include "../../PlatformIO/04_Communications/DeafDoorbell/Follower/src/Uptime.h"
#include <cstdio>
#include <initializer_list>

using virtualEsp::UptimeClock;
constexpr uint64_t dayMs = 86400000;
constexpr uint64_t wrapMs = 1ULL << 32;

static void checkBoundary(uint64_t origin) {
    UptimeClock clock{origin};
    const uint32_t start = clock.millis32();
    AlertTiming leader;
    leader.begin(start, 3000);
    doorbell::AlertHistory follower;
    assert(follower.accept(origin, 12, 2, 100));
    for (uint32_t offset : {12, 24, 36}) {
        clock.advanceTo(origin + offset);
        assert(!follower.accept(clock.uptimeMs, 12, 2, 100));
    }
    for (uint32_t offset : {249, 250, 369, 370, 619, 620, 999, 1000}) {
        clock.advanceTo(origin + offset);
        const bool expected = offset == 249 || offset == 370 || offset == 619 || offset == 1000;
        assert(doorbell::motorOn(clock.millis32(), start) == expected);
    }
    clock.advanceTo(origin + 2600);
    assert(leader.remaining(clock.millis32()) == 400);
    assert(leader.extend(clock.millis32(), 3000) == 3000);
    clock.advance(3000);
    assert(!leader.remaining(clock.millis32()));
    doorbell::Deadline recent;
    recent.arm(clock.uptimeMs, 201);
    assert(recent.pending(clock.uptimeMs + 200));
    assert(!recent.pending(clock.uptimeMs + 201));
    assert(!recent.pending(clock.uptimeMs + wrapMs));
    assert(!follower.accept(origin + 14999, 12, 2, 100));
    assert(follower.accept(origin + 15000, 12, 2, 100));
    assert(follower.accept(origin + 15000, 12, 3, 100));
    assert(follower.accept(origin + 15000, 13, 2, 100));
    assert(follower.accept(origin + 15000, 12, 2, 101));
    assert(follower.accept(origin + 15000 + wrapMs, 12, 2, 100));
}

int main() {
    checkBoundary(0);
    checkBoundary(30 * dayMs);
    for (uint64_t turn = 1; turn <= 16; ++turn) {
        const uint64_t edge = turn * (wrapMs / 2);
        for (uint32_t lead : {0, 1, 12, 120, 250, 620, 2599, 5600, 15000}) {
            checkBoundary(edge - lead);
        }
        doorbell::Deadline led;
        led.arm(edge - 120, 120);
        assert(!led.consume(edge - 1));
        assert(led.consume(edge));
        assert(!led.consume(edge + 1));
    }

    UptimeClock clock;
    doorbell::Deadline heartbeat;
    heartbeat.arm(0, 3000);
    // An unpaired follower does not poll its heartbeat until a leader is found.
    clock.advance(30 * dayMs);
    assert(static_cast<int32_t>(clock.millis32() - 3000u) < 0);
    assert(!heartbeat.pending(clock.uptimeMs));

    doorbell::AlertHistory cache;
    uint32_t beats = 0;
    uint32_t alerts = 0;
    uint32_t sequence = UINT32_MAX - 7;
    while (clock.uptimeMs < 400 * dayMs) {
        const uint32_t period = 60000 + (beats * 137u) % 8000;
        heartbeat.arm(clock.uptimeMs, period);
        clock.advance(period - 1);
        assert(heartbeat.pending(clock.uptimeMs));
        clock.advance(1);
        assert(!heartbeat.pending(clock.uptimeMs));
        if (beats % 60 == 0) {
            assert(cache.accept(clock.uptimeMs, 1, 3, sequence));
            assert(!cache.accept(clock.uptimeMs + 36, 1, 3, sequence));
            ++sequence;
            ++alerts;
        }
        ++beats;
    }
    assert(clock.uptimeMs / wrapMs == 8);
    std::printf("DeafDoorbell: 400 simulated days, 8 wraps, %u heartbeat intervals, %u alerts\n",
                beats, alerts);
}
