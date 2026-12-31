#include "GloveState.h"
#include <cassert>

int main() {
    glove::Packet state;
    int32_t values[] = {1, 0, 0, 1};
    auto bytes = reinterpret_cast<const uint8_t*>(values);
    assert(!glove::decode(nullptr, 16, state));
    assert(!glove::decode(bytes, 15, state));
    assert(!glove::decode(bytes, 17, state));
    assert(glove::decode(bytes, 16, state));
    values[0] = 2;
    assert(!glove::decode(bytes, 16, state));
    assert(state.finger[0] == 1 && state.finger[3] == 1);
    glove::Sensor sensor;
    assert(!sensor.update(true, 1));
    assert(!sensor.update(false, 40));
    assert(!sensor.update(true, 49));
    assert(!sensor.update(true, 99));
    assert(sensor.update(true, 100));
    assert(!sensor.update(true, 160));
    glove::Pulse pulse;
    pulse.trigger(UINT32_MAX - 99);
    assert(!pulse.finished(UINT32_MAX));
    assert(pulse.finished(0));
    pulse.trigger(0);
    pulse.trigger(80);
    assert(!pulse.finished(100));
    assert(pulse.finished(180));
    assert(!pulse.finished(181));
}
