#include <cassert>
#include "PiezoChange.h"

int main() {
    PiezoChange input;
    assert(!input.due(99));
    assert(input.due(100));
    assert(!input.changed(49));
    assert(input.changed(50));
    assert(!input.changed(99));
    assert(input.changed(0));
    assert(input.due(UINT32_MAX - 50));
    assert(!input.due(48));
    assert(input.due(49));
    return 0;
}
