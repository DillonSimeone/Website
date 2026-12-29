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
    const char* path = "/settings.json";
    LittleFS.files[path] = R"({"count":123,"brightness":0})";
    loadSettings();
    assert(settings.pixelCount == 123 && settings.brightness == 0);
    saveSettings();
    JsonDocument saved;
    assert(!deserializeJson(saved, LittleFS.files.at(path).c_str()));
    assert(saved["schemaVersion"] == 1);
    const String future = R"({"schemaVersion":3,"count":4})";
    LittleFS.files[path] = future;
    settings = {};
    loadSettings();
    saveSettings();
    assert(settings.pixelCount == 30 && LittleFS.files.at(path) == future);
}
