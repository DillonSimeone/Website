#include "DeviceFixture.h"

int main() {
    constexpr auto path = "/settings.json";
    LittleFS.files[path] = "{";
    loadSettings();
    assert(LittleFS.commits == 0 && LittleFS.files.at(path) == "{");
#ifdef EMBER_AUDIO
    assert(settings.micSource == 2 && settings.pixelCount == boardContract::audioCountDefault);
#else
    assert(settings.micSource == 0 && settings.pixelCount == boardContract::countDefault);
#endif
    LittleFS.files[path] = R"({
        "brightness":0,"count":99999,"pin":999,"wifiEnabled":false,
        "startup":"Second","playlist":["Unknown","First"],"durations":[40,22],
        "tunes":{"First":[50,80,100,180,110,30,600],"Second":[30,0,"bad",0,10,0,0]}
    })";
    loadSettings();
    assert(settings.brightness == 0 && settings.pixelCount == MAX_PIXELS);
    assert(settings.pixelPin == boardContract::pinDefault);
    assert(!settings.portalEnabled && !settings.captive);
    assert(bootPattern == 1 && playlist.size() == 1 && durationSec[0] == 22);
    assert(tunes[0].speed == 50 && tunes[0].transition == 600);
    assert(tunes[0].peak == 7000 && tunes[0].threshold == 0 && tunes[0].ramp == 1);
    assert(!tunes[1].changed && tunes[1].speed == 100);
    saveSettings();
    const String migrated = LittleFS.files.at(path);
    JsonDocument doc;
    assert(!deserializeJson(doc, migrated.c_str()));
    assert(doc["schemaVersion"] == 1);
    assert(doc["tunes"]["First"].size() == 10);
    playlist.clear();
    settings = {};
    tunes[0] = {};
    loadSettings();
    saveSettings();
    assert(migrated == LittleFS.files.at(path));
    for (Fault fault : {Fault::writeOpen, Fault::shortWrite, Fault::rename}) {
        LittleFS.fault = fault;
        settings.brightness = 120;
        saveSettings();
        assert(g_settingsDirty && !lock);
        assert(int32_t(nowMs - g_settingsChangedAtMs) < 0);
        stageRebootWithSettings(settings);
        assert(!g_stagedReboot && !rebootDelay && !lock);
        assert(LittleFS.files.size() == 1 && LittleFS.files.at(path) == migrated);
    }
    LittleFS.fault = Fault::none;
    nowMs += 5300;
    flushSettingsIfDirty();
    assert(!g_settingsDirty && LittleFS.files.at(path) != migrated);
    Settings next = settings;
    next.brightness = 5;
    stageRebootWithSettings(next);
    assert(g_stagedReboot && rebootDelay == 200 && !lock);
    assert(settings.brightness == 120 && g_stagedSettings.brightness == 5);
    assert(!deserializeJson(doc, LittleFS.files.at(path).c_str()));
    assert(doc["brightness"] == 5);
    assert(!saveSettingsStruct(settings, false));
    LittleFS.fault = Fault::rename;
    stageRebootWithSettings(settings);
    assert(g_stagedReboot && g_stagedSettings.brightness == 5);
    assert(LittleFS.commits == 4);

    // A live stream can pause long enough for debounce between edits.
    g_stagedReboot = false;
    LittleFS.fault = Fault::none;
    for (int index = 0; index < 16; ++index) {
        settings.brightness = 50 + index;
        g_settingsDirty = true;
        g_settingsChangedAtMs = nowMs;
        nowMs += 300;
        flushSettingsIfDirty();
    }
    assert(g_settingsDirty && LittleFS.commits == 4);
    nowMs += 200;
    flushSettingsIfDirty();
    assert(!g_settingsDirty && LittleFS.commits == 5);
    assert(!deserializeJson(doc, LittleFS.files.at(path).c_str()));
    assert(doc["brightness"] == 65);
    settings.brightness = 42;
    g_settingsDirty = true;
    commitSettings(true, true);
    assert(!g_settingsDirty && LittleFS.commits == 6);
}
