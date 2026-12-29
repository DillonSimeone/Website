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

void loadSettings();
void saveSettings();
void loadPattern(const String& name);
void savePattern(const String& name, const String& code);
String getPatternList();
