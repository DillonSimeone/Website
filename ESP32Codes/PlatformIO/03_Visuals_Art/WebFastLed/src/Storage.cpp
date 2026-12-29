#include <StorageSchema.h>
#include "Storage.h"
#include <LittleFS.h>
#include <ArduinoJson.h>
#include <mutex>

Settings settings;
static constexpr uint8_t settingsVersion = 1;
static bool storageBlocked = false;
namespace {
std::mutex patternMutex;
String currentPatternCode;
}

void setPatternCode(const String& code) {
    std::lock_guard<std::mutex> guard(patternMutex);
    currentPatternCode = code;
}

String patternCode() {
    std::lock_guard<std::mutex> guard(patternMutex);
    return currentPatternCode;
}

String currentPatternName = "Untitled";

// --- Settings Management ---
void loadSettings() {
    if (LittleFS.exists("/settings.json")) {
        File file = LittleFS.open("/settings.json", "r");
        JsonDocument doc;
        if (!file || deserializeJson(doc, file) || !storageSchema::accepts<JsonObjectConst>(doc, settingsVersion)) {
            file.close();
            storageBlocked = true;
            Serial.println("Unsupported or invalid settings, writes disabled");
            return;
        }
        settings.pixelPin = doc["pin"] | 2;
        settings.pixelCount = constrain((doc["count"] | 30), 1, 1000);
        settings.brightness = constrain((doc["brightness"] | 128), 0, 255);
        strlcpy(settings.hostname, doc["hostname"] | "WFL", sizeof(settings.hostname));
        strlcpy(settings.wifiSSID, doc["ssid"] | "", sizeof(settings.wifiSSID));
        strlcpy(settings.wifiPass, doc["pass"] | "", sizeof(settings.wifiPass));
        file.close();
    }
}

void saveSettings() {
    if (storageBlocked) {
        return;
    }
    JsonDocument doc;
    doc[storageSchema::key] = settingsVersion;
    doc["pin"] = settings.pixelPin;
    doc["count"] = settings.pixelCount;
    doc["brightness"] = settings.brightness;
    doc["hostname"] = settings.hostname;
    doc["ssid"] = settings.wifiSSID;
    doc["pass"] = settings.wifiPass;
    constexpr auto tmp = "/settings.tmp";
    if (doc.overflowed()) {
        return;
    }
    File file = LittleFS.open(tmp, "w");
    if (!file) {
        return;
    }
    const size_t written = serializeJson(doc, file);
    file.close();
    if (written != measureJson(doc) || !LittleFS.rename(tmp, "/settings.json")) {
        LittleFS.remove(tmp);
    }
}

// --- Pattern Management ---
void loadPattern(const String& name) {
    String path = "/patterns/" + name + ".wfl";
    if (LittleFS.exists(path)) {
        File file = LittleFS.open(path, "r");
        setPatternCode(file.readString());
        currentPatternName = name;
        file.close();
    }
}

void savePattern(const String& name, const String& code) {
    // Ensure patterns directory exists
    if (!LittleFS.exists("/patterns")) {
        LittleFS.mkdir("/patterns");
    }
    String path = "/patterns/" + name + ".wfl";
    File file = LittleFS.open(path, "w");
    file.print(code);
    file.close();
    currentPatternName = name;
    setPatternCode(code);
}

String getPatternList() {
    JsonDocument doc;
    JsonArray arr = doc.to<JsonArray>();

    File root = LittleFS.open("/patterns");
    if (root && root.isDirectory()) {
        File file = root.openNextFile();
        while (file) {
            String name = file.name();
            if (name.endsWith(".wfl")) {
                name = name.substring(0, name.length() - 4);
                arr.add(name);
            }
            file = root.openNextFile();
        }
    }

    String result;
    serializeJson(doc, result);
    return result;
}
