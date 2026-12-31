#include <FieldTrace.h>
#include <cassert>

int main() {
    int calls = 0;
    C3_TRACE(Serial.printf("absent %u", ++calls));
    C3_TRACE(Serial.println(missingSymbol));
    assert(calls == 0 && C3_TRACE_ROOM() == 0);
}
