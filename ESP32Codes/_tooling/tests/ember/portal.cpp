#include <cassert>
#include <string>
#include "../../../PlatformIO/03_Visuals_Art/Ember/firmware/src/BoardContract.h"

// Only the platform and program swap are doubles. Exercise the real mutations.
struct String : std::string {
    using std::string::string;
    bool isEmpty() const { return empty(); }
};
struct {
    void printf(const char*, ...) {}
} Serial;
struct Settings {
    int pixelCount = 100;
    int brightness = 128;
    int gateThreshold = 200;
    int cycleSeconds = 5;
    bool audioGateEnabled = false;
    bool autoCycle = false;
} settings, g_stagedSettings;

constexpr int MAX_PIXELS = boardContract::countMax;
constexpr int g_stateMu = 1;
constexpr int portMAX_DELAY = 10000;
constexpr bool pdTRUE = true;
bool locked = false;
bool busy = false;
bool g_stagedReboot = true;
bool g_broadcastStatus = false;
int g_clearTailTo = 0;
int g_showcaseIdx = 0;
int g_lastCycleMs = 0;
int nowMs = 42;
int saves = 0;
int activations = 0;
String g_currentName, g_currentSource, g_lastError;

int millis() { return nowMs; }
int pdMS_TO_TICKS(int ms) { return ms; }
long constrain(long value, long low, long high) {
    return value < low ? low : value > high ? high : value;
}
bool xSemaphoreTake(int, int) {
    assert(!locked);
    locked = !busy;
    return locked;
}
void xSemaphoreGive(int) {
    assert(locked);
    locked = false;
}
void markSettingsDirty() {
    assert(!locked);
    ++saves;
}
void markActiveDirty() {
    assert(!locked);
    ++activations;
}
int findShowcaseIndexByName(const String& name) {
    assert(locked);
    return name == "Demo" ? 3 : -1;
}
bool recompile(const String& code, String& error) {
    assert(!locked);
    error = code == "bad" ? "syntax" : "";
    return error.empty();
}

#include "../../../PlatformIO/03_Visuals_Art/Ember/firmware/src/portal/LiveControls.h"

int main() {
    busy = true;
    assert(!setPortalCount(50));
    assert(settings.pixelCount == 100 && !locked && saves == 0);
    busy = false;
    assert(setPortalCount(-1));
    assert(settings.pixelCount == boardContract::countMin);
    assert(g_stagedSettings.pixelCount == settings.pixelCount && g_clearTailTo == 100);
    assert(setPortalCount(0) && saves == 1 && g_broadcastStatus);
    assert(setPortalCount(99999) && settings.pixelCount == MAX_PIXELS);
    setPortalBrightness(-1);
    assert(settings.brightness == 0);
    setPortalBrightness(999);
    assert(settings.brightness == boardContract::brightnessMax);
    setPortalGate(true, 0, true, 1);
    assert(settings.gateThreshold == 200 && settings.cycleSeconds == boardContract::cycleSecMin);
    assert(g_lastCycleMs == 42);
    nowMs = 100;
    setPortalGate(false, 50000, true, 99999);
    assert(settings.gateThreshold == 30000 && settings.cycleSeconds == boardContract::cycleSecMax);
    assert(g_lastCycleMs == 42);
    String name, error;
    assert(applyLiveCode("ok", "Demo", name, error));
    assert(name == "Demo" && g_showcaseIdx == 3 && activations == 1);
    assert(!applyLiveCode("bad", "Other", name, error));
    assert(name == "Demo" && g_currentSource == "ok" && g_lastError == "syntax");
    assert(activations == 1 && !locked);
}
