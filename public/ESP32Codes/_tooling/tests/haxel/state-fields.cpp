#include "web/StateFields.h"
#include <cassert>
#include <cstring>

int main() {
    using namespace haxel::web;
    struct {
        int numBins = 9;
        int dividers[4] = {1, 3, 5, 7};
        const char* binPatterns[5] = {"a", "b", "c", "d", "e"};
    } state;
    JsonDocument doc;
    writeBins(doc.to<JsonObject>(), state);
    assert(doc["numBins"] == 5 && doc["dividers"].size() == 4);
    assert(doc["dividers"][3] == 7 && doc["binPatterns"][4] == "e");
    state.numBins = -1;
    writeBins(doc.to<JsonObject>(), state);
    assert(doc["numBins"] == 1 && doc["dividers"].size() == 0 && doc["binPatterns"].size() == 1);
    for (auto format : {PinFormat::Ble, PinFormat::Http}) {
        writePinInfo(doc.to<JsonObject>(), format, 4, [](int pin) {
            return pin == 4 ? "busy" : nullptr;
        });
        const auto key = format == PinFormat::Ble ? "unavail" : "unavailable";
        assert(doc.size() == 2 && doc["maxPin"] == 4);
        assert(doc[key].size() == 1 && doc[key][0]["p"] == 4 && doc[key][0]["r"] == "busy");
    }
}
