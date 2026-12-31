#pragma once
#include <Arduino.h>

// --- Configuration ---
struct Settings {
    int pixelPin = 2;
    int pixelCount = 30;
    int brightness = 128;
    char hostname[32] = "WFL";
    char wifiSSID[64] = "";
    char wifiPass[64] = "";
};

extern Settings settings;
extern String currentPatternName;
void setPatternCode(const String& code);
String patternCode();
bool refreshPattern(String& active);

void loadSettings();
bool saveSettings();
void markBrightnessDirty();
bool flushBrightness(bool force = false);
void loadPattern(const String& name);
void savePattern(const String& name, const String& code);
String getPatternList();
