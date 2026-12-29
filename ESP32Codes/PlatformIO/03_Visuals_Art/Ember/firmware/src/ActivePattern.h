#pragma once

// The caller holds g_fsMu. Publish the source and its name in a single rename.
static constexpr auto activePath = "/active.json";
static constexpr uint8_t activeVersion = 1;
static bool activeBlocked = false;

static void loadActivePattern(String& name, String& code) {
    activeBlocked = false;
    if (LittleFS.exists(activePath)) {
        File file = LittleFS.open(activePath, "r");
        JsonDocument doc;
        activeBlocked = !file || deserializeJson(doc, file) ||
            !storageSchema::accepts<JsonObjectConst>(doc, activeVersion) ||
            !doc["code"].is<const char*>() || !doc["name"].is<const char*>();
        file.close();
        if (!activeBlocked) {
            name = doc["name"].as<const char*>();
            code = doc["code"].as<const char*>();
        }
        return;
    }
    if (LittleFS.exists("/active.wfl")) {
        File file = LittleFS.open("/active.wfl", "r");
        if (file) {
            code = file.readString();
            file.close();
            if (LittleFS.exists("/active_name.txt")) {
                File label = LittleFS.open("/active_name.txt", "r");
                if (label) {
                    name = label.readString();
                    label.close();
                }
            }
        }
    }
}

static bool storeActivePattern(const String& name, const String& code) {
    if (activeBlocked) {
        return false;
    }
    JsonDocument doc;
    doc[storageSchema::key] = activeVersion;
    doc["name"] = name;
    doc["code"] = code;
    String record;
    return !doc.overflowed() && serializeJson(doc, record) == measureJson(doc) &&
           writeFileAtomic(activePath, record);
}
