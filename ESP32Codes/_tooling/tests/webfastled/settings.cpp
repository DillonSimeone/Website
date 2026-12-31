#include <FaultCampaign.h>
#include <Arduino.h>
template<class T> T constrain(T v, T low, T high) {
    return std::min(high, std::max(low, v));
}
size_t strlcpy(char* dst, const char* src, size_t n) {
    size_t size = strlen(src);
    size_t count = std::min(size, n-1);
    memmove(dst, src, count);
    dst[count] = 0;
    return size;
}
#include "Storage.cpp"

int main() {
    String active;
    setPatternCode("red");
    assert(refreshPattern(active) && active == "red");
    assert(!refreshPattern(active));
    setPatternCode("blue");
    assert(refreshPattern(active) && active == "blue");
    const char* path = "/settings.json";
    LittleFS.files[path] = R"({"count":123,"brightness":0})";
    virtualEsp::campaign("webfastled-settings", "fs:published", [path] {
        LittleFS = {};
        LittleFS.files[path] = R"({"count":123,"brightness":0})";
        settings = {};
        settings.pixelCount = 64;
        settings.brightness = 42;
    }, [] {
        saveSettings();
    }, [](bool published) {
        virtualEsp::board.reset(ESP_RST_POWERON);
        settings = {};
        loadSettings();
        return !storageBlocked && settings.pixelCount == (published ? 64 : 123) &&
               settings.brightness == (published ? 42 : 0);
    });
    LittleFS.files[path] = R"({"count":123,"brightness":0})";
    loadSettings();
    assert(settings.pixelCount == 123 && settings.brightness == 0);
    saveSettings();
    JsonDocument saved;
    assert(!deserializeJson(saved, LittleFS.files.at(path).c_str()));
    assert(saved["schemaVersion"] == 1);
    const int baseline = LittleFS.commits;
    nowMs = UINT32_MAX - 3000;
    for (int i = 0; i < 300; ++i) {
        settings.brightness = i % 256;
        markBrightnessDirty();
        nowMs += 33;
        assert(!flushBrightness());
    }
    assert(LittleFS.commits == baseline);
    nowMs += 500;
    assert(flushBrightness() && LittleFS.commits == baseline + 1);
    assert(!deserializeJson(saved, LittleFS.files.at(path).c_str()));
    assert(saved["brightness"] == 43);
    settings.brightness = 9;
    markBrightnessDirty();
    nowMs += 4999;
    assert(!flushBrightness());
    ++nowMs;
    LittleFS.fault = Fault::rename;
    assert(!flushBrightness());
    LittleFS.fault = Fault::none;
    assert(!flushBrightness());
    assert(flushBrightness(true) && LittleFS.commits == baseline + 2);
    const String future = R"({"schemaVersion":3,"count":4})";
    LittleFS.files[path] = future;
    settings = {};
    loadSettings();
    saveSettings();
    assert(settings.pixelCount == 30 && LittleFS.files.at(path) == future);
}
