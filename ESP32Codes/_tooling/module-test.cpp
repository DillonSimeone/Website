// Host test for the hardware-independent audio and BLE contracts.
#include "../PlatformIO/00_SharedCode/AudioProcessing/src/AudioProcessing.h"
#include "../PlatformIO/00_SharedCode/BleNotifications/src/BleNotifications.h"
#include <assert.h>

struct Characteristic {
    int stage = 0;
    void setValue(const char*) {
        assert(stage == 0);
        stage = 1;
    }
    void notify() {
        assert(stage == 1);
        stage = 2;
    }
};

int main() {
    using namespace audioProcessing;
    const int32_t raw[] = {49152, -65536};
    float samples[4] = {0, 0, 1, 2};
    assert(!appendSlots(samples, nullptr, 0));
    assert(!appendSlots(samples, raw, 5));
    assert(appendSlots(samples, raw, 2));
    assert(samples[0] == 1 && samples[1] == 2 && samples[2] == 3 && samples[3] == -4);
    const auto result = levels(4, [&](size_t i) { return samples[i]; });
    assert(result.peak == 4 && result.rms == sqrtf(7.5f));
    assert(levels(0, [](size_t) { return 1.0f; }).rms == 0);
    float real[4] = {};
    float imag[4] = {1, 2, 3, 4};
    assert(centerForFft(samples, real, imag) == 2.25f);
    assert(real[0] == 0.5f && real[3] == -4.5f);
    for (float value : imag) {
        assert(value == 0);
    }
    assert(smooth(0, 1, 0.5f, 0.25f) == 0.5f);
    assert(smooth(1, 0, 0.5f, 0.25f) == 0.75f);
    assert(bleNotifications::capacity(2) == 0);
    assert(bleNotifications::capacity(23) == 20);
    assert(bleNotifications::subscribed(3) && !bleNotifications::subscribed(2));
    Characteristic characteristic;
    bleNotifications::publish(characteristic, "ok");
    assert(characteristic.stage == 2);
}
