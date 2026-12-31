#include <FaultCampaign.h>
#include "DeviceFixture.h"
#include <Preferences.h>
using virtualEsp::board;

namespace shared_wifi {
    const char* resetReasonLabel(int) { return "simulated"; }
}
#include "BrownoutGuard.h"

int g_progMu, g_rmtAdcMu, g_wsMu, g_showcaseIdx;
uint32_t g_lastCycleMs;
String g_currentSource, g_currentName, g_lastError;
bool initFastLED() {
    board.record("pixels");
    return true;
}
bool recompile(const String& src, String&) {
    board.record("compile:" + src);
    return src != "invalid";
}
void setupWiFi() { board.record("wifi"); }
void startPortal() { board.record("portal"); }
void setupMDNS() { board.record("mdns"); }
constexpr int WIFI_OFF = 0;
struct {
    void mode(int) { board.record("offline"); }
} WiFi;
void renderTask(void*) {}
namespace audio {
    void start() { board.record("audio"); }
}
#include "Boot.h"
#include "RuntimeHealth.h"

static void reset(ResetReason reason) {
    board.reset(reason);
    settings = {};
    playlist.clear();
    bootPattern = 0;
    g_brownoutCount = 0;
    g_brownoutLockout = false;
    g_brownoutCleared = false;
    for (auto& tune : tunes) {
        tune = {};
    }
}

int main() {
    static_assert(emberHealth::maintenanceMs == 86400000ULL, "Daily maintenance");
    emberHealth::Monitor monitor;
    const uint32_t nearWrap = UINT32_MAX - 30000;
    assert(!monitor.stalled(nearWrap, 10));
    assert(!monitor.stalled(nearWrap + 59999, 10));
    assert(monitor.stalled(nearWrap + 60000, 10));
    assert(!monitor.stalled(nearWrap + 60001, 11));
    for (uint32_t i = 1; i <= 180; ++i) {
        assert(!monitor.stalled(nearWrap + 60001 + 1000 * i, i * 1000));
    }
#ifdef EMBER_AUDIO
    constexpr auto settingsCase = "ember-audio-settings";
    constexpr auto patternCase = "ember-audio-pattern";
#else
    constexpr auto settingsCase = "ember-settings";
    constexpr auto patternCase = "ember-pattern";
#endif
    auto seed = [] {
        LittleFS = {};
        board.nvs.clear();
        reset(ESP_RST_POWERON);
        assert(bootDevice());
        settings.brightness = 42;
        assert(saveSettingsStruct(settings, false));
        assert(storeActivePattern("previous", "alpha"));
    };
    virtualEsp::campaign(settingsCase, "fs:published", seed, [] {
        settings.brightness = 88;
        settings.cpuMHz = 80;
        assert(saveSettingsStruct(settings, false));
    }, [](bool published) {
        reset(ESP_RST_POWERON);
        return bootDevice() && !LittleFS.exists("/ember.tmp") &&
            settings.brightness == (published ? 88 : 42) && board.cpuMHz == (published ? 80 : 160);
    });
    virtualEsp::campaign(patternCase, "fs:published", seed, [] {
        assert(storeActivePattern("next", "beta"));
    }, [](bool published) {
        reset(ESP_RST_POWERON);
        return bootDevice() && !LittleFS.exists("/ember.tmp") &&
            g_currentName == (published ? "next" : "previous") &&
            g_currentSource == (published ? "beta" : "alpha");
    });
    LittleFS = {};
    board.nvs.clear();
    reset(ESP_RST_POWERON);
    assert(bootDevice());
    assert((board.events == std::vector<std::string>{"reset", "serial", "mount",
        "nvs:ember_pwr", "write:ember_pwr/schemaVersion", "pixels", "compile:one",
        "wifi", "portal", "mdns", "task:render", "audio"}));
    settings.wifiEnabled = false;
    settings.cpuMHz = 80;
    bootPattern = 1;
    saveSettings();
    LittleFS.files["/active.wfl"] = "invalid";
    reset(ESP_RST_SW);
    assert(bootDevice() && board.cpuMHz == 80 && g_currentSource == "two");
    assert(board.events.at(board.events.size()-3) == "offline");
    LittleFS.files["/active.wfl"] = "custom";
    reset(ESP_RST_BROWNOUT);
    assert(bootDevice() && g_currentSource == "custom" && g_brownoutCount == 1);
    reset(ESP_RST_BROWNOUT);
    assert(bootDevice() && g_brownoutLockout);
    serviceBrownoutGuard(millis());
    assert(digitalRead(8) == 255);
    reset(ESP_RST_TASK_WDT);
    assert(bootDevice() && g_brownoutLockout);
    resetBrownoutGuard();
    reset(ESP_RST_BROWNOUT);
    nowMs = UINT32_MAX - 600;
    assert(bootDevice() && !g_brownoutLockout);
    delay(9999);
    serviceBrownoutGuard(millis());
    assert(g_brownoutCount == 1);
    delay(1);
    serviceBrownoutGuard(millis());
    assert(g_brownoutCount == 0);
    reset(ESP_RST_SW);
    board.failMutex = 2;
    assert(!bootDevice() && board.events.back() == "serial");
    reset(ESP_RST_SW);
    board.failMount = true;
    assert(!bootDevice() && board.events.back() == "mount");
    reset(ESP_RST_SW);
    board.failTask = true;
    assert(!bootDevice() && board.events.back() == "task:render");
    reset(ESP_RST_SW);
    board.nvs["ember_pwr"]["schemaVersion"] = uint8_t(2);
    assert(!bootDevice() && board.events.back() == "nvs:ember_pwr");
    reset(ESP_RST_SW);
    const String future = R"({"schemaVersion":2,"unknown":true})";
    LittleFS.files["/settings.json"] = future;
    assert(!bootDevice() && board.events.back() == "r:/settings.json");
    flushSettingsIfDirty();
    assert(!saveSettingsStruct(settings, true));
    assert(LittleFS.files.at("/settings.json") == future && !lock);
    stageRebootWithSettings(settings);
    assert(!rebootDelay);
}
