#include <Rejuvenation.h>
#include <cassert>
#include <cstdio>

using namespace rejuvenation;
struct State {
    uint32_t pattern;
    uint32_t brightness;
};

int main() {
    Policy policy;
    Record<State> rtc{};
    State state{};
    Gate health;
    assert(!health.poll(100, 0, false, policy));
    assert(!health.poll(600000, 24576, false, policy));
    assert(!health.poll(900000, 24575, false, policy));
    assert(!health.poll(1079999, 65536, false, policy));
    assert(!health.poll(1080000, 65536, true, policy));
    assert(!health.poll(1259999, 65536, false, policy));
    assert(health.poll(1260000, 65536, false, policy));
    for (unsigned cycle = 1; cycle <= 1000; ++cycle) {
        Gate age;
        age.resumed();
        assert(!age.poll(600000, 1024, false, policy));
        assert(!age.poll(6 * dayMs, 1024, false, policy));
        assert(!age.poll(7 * dayMs, 65536, false, policy));
        assert(!age.poll(8 * dayMs, 65536, true, policy));
        assert(!age.poll(8 * dayMs + 179999, 65536, false, policy));
        assert(age.poll(8 * dayMs + 180000, 65536, false, policy));
        rtc.save(17, {cycle, cycle % 256});
        assert(rtc.consume(true, 17, state));
        assert(state.pattern == cycle && state.brightness == cycle % 256);
        assert(!rtc.consume(true, 17, state));
        rtc.save(17, state);
        assert(!rtc.consume(false, 17, state));
        assert(!rtc.consume(true, 17, state));
        rtc.save(17, state);
        assert(!rtc.consume(true, 18, state));
        rtc.save(17, state);
        rtc.bytes[cycle % sizeof(State)] ^= 1;
        assert(!rtc.consume(true, 17, state));
    }
    puts("Rejuvenation: 1000 simulated RTC handoffs, cold, corrupt, stale and wrong-tag checks passed");
}
