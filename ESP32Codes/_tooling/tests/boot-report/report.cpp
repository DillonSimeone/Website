#include <C3BootReport.h>

int main() {
    assert(!c3Boot::due(999));
    assert(c3Boot::due(1000));
    c3Boot::report("ember", 1000, 0, "ok");
    Serial.attached = true;
    for (unsigned ms = 2000; ms <= 4000; ms += 1000) {
        assert(c3Boot::due(ms));
        c3Boot::report("ember", ms, ms / 10, "ok");
        assert(!c3Boot::due(ms + 1));
    }
    assert(!c3Boot::due(40001));
    assert(!c3Boot::due(5000));
}
