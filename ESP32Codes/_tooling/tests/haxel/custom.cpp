#include <Arduino.h>
#include "patterns/PatternStorage.cpp"

int main() {
    using namespace haxel::patterns;
    auto& registry = haxel::core::PatternRegistry::instance();
    const char* path = "/custom_patterns.json";
    LittleFS.files[path] = R"([{"id":"fixture","name":"Test","code":"0.5"}])";
    loadCustomPatterns(registry);
    assert(registry.find("fixture"));
    saveCustomPatterns(registry);
    JsonDocument saved;
    assert(!deserializeJson(saved, LittleFS.files.at(path).c_str()));
    assert(saved["schemaVersion"] == 1 && saved["patterns"][0]["id"] == "fixture");
    registry.unregisterPattern("fixture");
    loadCustomPatterns(registry);
    assert(registry.find("fixture"));
    JsonDocument wire;
    serializeCustomPatterns(registry, wire);
    assert(wire.is<JsonArray>() && wire.size() == 1);
    const String future = R"({"schemaVersion":2,"patterns":[]})";
    LittleFS.files[path] = future;
    loadCustomPatterns(registry);
    saveCustomPatterns(registry);
    assert(LittleFS.files.at(path) == future);
    registry.unregisterPattern("fixture");
}
