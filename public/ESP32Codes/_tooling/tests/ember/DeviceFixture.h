#pragma once
#include <LittleFS.h>
#include <ArduinoJson.h>
#include "DeviceSettings.h"

constexpr int MAX_PIXELS = boardContract::countMax;
constexpr int kShowcaseCount = 2;
struct Pattern { const char* name; const char* code; };
constexpr Pattern kShowcasePatterns[] = {{"First", "one"}, {"Second", "two"}};
int findShowcaseIndexByName(const String& name) {
    for (int i = 0; i < kShowcaseCount; ++i) {
        if (!strcmp(kShowcasePatterns[i].name, name.c_str())) {
            return i;
        }
    }
    return -1;
}
int bootPattern = 0;
int durationSec[kShowcaseCount] = {};
std::vector<int> playlist;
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
Settings g_stagedSettings;
bool g_settingsDirty = false;
bool g_stagedReboot = false;
uint32_t g_settingsChangedAtMs = 0;
int rebootDelay = 0;
void scheduleReboot(int delayMs) { rebootDelay = delayMs; }
int g_fsMu = 1, g_stateMu = 2;
int& lock = virtualEsp::board.lock;

#include "PatternTune.h"
#include "SettingsCommit.h"
