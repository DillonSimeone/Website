#include <cassert>
#include "Envelope.h"

int main() {
    Envelope meter;
    assert(meter.update(0) == 0);
    assert(meter.update(1) == 0.5f);
    assert(meter.update(0) == 0.375f);
    return 0;
}
