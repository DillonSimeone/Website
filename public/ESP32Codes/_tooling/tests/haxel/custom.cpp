#include <FaultCampaign.h>
#include <Arduino.h>
#include "patterns/PatternStorage.cpp"

int main() {
    using namespace haxel::patterns;
    auto& registry = haxel::core::PatternRegistry::instance();
    const char* path = "/custom_patterns.json";
    LittleFS.files[path] = R"([{"id":"fixture","name":"Test","code":"0.5"}])";
    loadCustomPatterns(registry);
    assert(registry.find("fixture"));
    virtualEsp::campaign("haxel-patterns", "fs:published", [path] {
        LittleFS = {};
        LittleFS.files[path] = "[]";
    }, [&registry] {
        saveCustomPatterns(registry);
    }, [path](bool published) {
        virtualEsp::board.reset(ESP_RST_POWERON);
        JsonDocument record;
        if (deserializeJson(record, LittleFS.files.at(path).c_str())) {
            return false;
        }
        return published ? record["patterns"][0]["id"] == "fixture" && record["patterns"][0]["code"] == "0.5" :
            record.is<JsonArray>() && !record.size();
    });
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
