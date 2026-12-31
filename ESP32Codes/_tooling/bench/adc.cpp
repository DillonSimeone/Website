#include "Measurement.h"
#include <cassert>
#include <initializer_list>

int main() {
    for (unsigned hz : {700u, 1200u}) {
        bench::Window window;
        for (unsigned i = 0; i < bench::samples; ++i) {
            const float phase = 6.28318530718f * hz * i / 4000;
            window.add(unsigned(1550 + 100 * sinf(phase)), 0);
        }
        assert(window.rms() > 69 && window.rms() < 72);
        assert(window.clipped == 0 && window.late == 0);
        assert((hz == 700 ? window.low : window.high).amplitude() > 99);
        assert((hz == 700 ? window.high : window.low).amplitude() < 1);
    }
    bench::Window rail;
    for (unsigned i = 0; i < bench::samples; ++i) {
        rail.add(4095, 200);
    }
    assert(rail.clipped == 800 && rail.minimum == 4095);
    assert(rail.late == 800 && rail.rms() < 2);
}
