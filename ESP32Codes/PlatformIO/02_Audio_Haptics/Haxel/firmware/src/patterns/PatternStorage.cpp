#include <StorageSchema.h>
#include "PatternStorage.h"
#include <cstring>
#include <LittleFS.h>
#include <ArduinoJson.h>
#include "CustomPattern.h"

namespace haxel::patterns {

static constexpr uint8_t patternsVersion = 1;
static bool patternsBlocked = false;

void loadCustomPatterns(core::PatternRegistry& reg) {
    if (!LittleFS.exists("/custom_patterns.json")) {
        return;
    }
    File f = LittleFS.open("/custom_patterns.json", "r");
    if (!f) {
        patternsBlocked = true;
        log_e("Failed to open /custom_patterns.json");
        return;
    }
    JsonDocument doc;
    DeserializationError err = deserializeJson(doc, f);
    f.close();
    const bool legacy = doc.is<JsonArray>();
    if (err || (!legacy && (!storageSchema::accepts<JsonObjectConst>(doc, patternsVersion) ||
                            !doc["patterns"].is<JsonArray>()))) {
        patternsBlocked = true;
        log_e("Failed to parse /custom_patterns.json");
        return;
    }
    JsonArray arr = legacy ? doc.as<JsonArray>() : doc["patterns"].as<JsonArray>();
    for (JsonVariant v : arr) {
        JsonObject obj = v.as<JsonObject>();
        std::string id = obj["id"] | "";
        std::string name = obj["name"] | "";
        std::string code = obj["code"] | "";
        if (!id.empty() && !code.empty()) {
            core::IPattern* existing = reg.find(id.c_str());
            if (existing && strcmp(existing->meta().category, "custom") != 0) {
                log_w("Ignoring custom pattern '%s' that conflicts with built-in", id.c_str());
                continue;
            }
            if (existing) reg.unregisterPattern(id.c_str());
            CustomPattern* cp = new CustomPattern(id, name, code);
            reg.registerCustomPattern(cp);
        }
    }
}

static void appendPatterns(const core::PatternRegistry& reg, JsonArray arr) {
    for (auto* pattern : reg.snapshot()) {
        reg.lockEval();
        if (reg.contains(pattern) && strcmp(pattern->meta().category, "custom") == 0) {
            const auto* custom = static_cast<const CustomPattern*>(pattern);
            JsonObject obj = arr.add<JsonObject>();
            obj["id"] = std::string(custom->id());
            obj["name"] = custom->getName();
            obj["code"] = custom->getCode();
        }
        reg.unlockEval();
    }
}

void serializeCustomPatterns(const core::PatternRegistry& reg, JsonDocument& doc) {
    appendPatterns(reg, doc.to<JsonArray>());
}

void saveCustomPatterns(const core::PatternRegistry& reg) {
    if (patternsBlocked) {
        return;
    }
    JsonDocument doc;
    doc[storageSchema::key] = patternsVersion;
    appendPatterns(reg, doc["patterns"].to<JsonArray>());
    constexpr auto tmp = "/patterns.tmp";
    if (doc.overflowed()) {
        return;
    }
    File f = LittleFS.open(tmp, "w");
    if (!f) {
        return;
    }
    const size_t written = serializeJson(doc, f);
    f.close();
    if (written != measureJson(doc) || !LittleFS.rename(tmp, "/custom_patterns.json")) {
        LittleFS.remove(tmp);
        log_e("Custom pattern save failed");
    }
}

} // namespace haxel::patterns
