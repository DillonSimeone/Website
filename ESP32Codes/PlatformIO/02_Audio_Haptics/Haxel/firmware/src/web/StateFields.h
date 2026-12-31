#pragma once
#include <ArduinoJson.h>

namespace haxel::web {

inline int binCount(int count) {
    return count < 1 ? 1 : (count > 5 ? 5 : count);
}

template<class State>
void writeBins(JsonObject out, const State& state) {
    const int count = binCount(state.numBins);
    out["numBins"] = count;
    auto dividers = out["dividers"].to<JsonArray>();
    for (int i = 0; i < count - 1; ++i) {
        dividers.add(state.dividers[i]);
    }
    auto patterns = out["binPatterns"].to<JsonArray>();
    for (int i = 0; i < count; ++i) {
        patterns.add(state.binPatterns[i]);
    }
}

enum class PinFormat { Http, Ble };

template<class Reason>
void writePinInfo(JsonObject out, PinFormat format, int maxPin, Reason reasonFor) {
    out["maxPin"] = maxPin;
    const char* key = format == PinFormat::Ble ? "unavail" : "unavailable";
    auto unavailable = out[key].to<JsonArray>();
    for (int pin = 0; pin <= maxPin; ++pin) {
        const char* reason = reasonFor(pin);
        if (reason) {
            auto entry = unavailable.add<JsonObject>();
            entry["p"] = pin;
            entry["r"] = reason;
        }
    }
}

} // namespace haxel::web
