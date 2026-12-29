#include <cassert>
#include "app/Cadence.h"

int main() {
    haxel::app::Cadence cadence;
    assert(cadence.engineMs == 4 && cadence.ledMs == 33 && cadence.houseMs == 20);
    for (int ms = 20; ms <= 60000; ms += 20) {
        const auto due = cadence.advance();
        assert(due.controls == (ms % 100 == 0));
        assert(due.displayAndBroadcast == (ms % 200 == 0));
        assert(due.radioPower == (ms % 30000 == 0));
    }
    assert(!cadence.stopEdge(false));
    assert(cadence.stopEdge(true));
    assert(!cadence.stopEdge(true));
    assert(!cadence.stopEdge(false));
    assert(cadence.stopEdge(true));
}
