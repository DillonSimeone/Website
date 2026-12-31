#include <FaultCampaign.h>
#include "core/RuntimeStore.cpp"

int main() {
    using namespace haxel::core;
    RuntimeSnapshot snapshot;
    assert(!loadRuntime(snapshot) && snapshot.on);
    LittleFS.files[kRuntimePath] = R"({"on":false,"pattern":"Pulse","numBins":100})";
    assert(loadRuntime(snapshot) && !snapshot.on && snapshot.numBins == 5);
    assert(saveRuntime(snapshot));
    JsonDocument saved;
    assert(!deserializeJson(saved, LittleFS.files.at(kRuntimePath).c_str()));
    assert(saved["schemaVersion"] == 1 && saved["pattern"] == "Pulse");
    const String previous = LittleFS.files.at(kRuntimePath);
    snapshot.on = true;
    LittleFS.fault = Fault::shortWrite;
    assert(!saveRuntime(snapshot) && LittleFS.files.at(kRuntimePath) == previous);
    LittleFS.fault = Fault::none;
    virtualEsp::campaign("haxel-runtime", "fs:published", [&previous] {
        LittleFS = {};
        LittleFS.files[kRuntimePath] = previous;
    }, [&snapshot] {
        snapshot.numBins = 2;
        assert(saveRuntime(snapshot));
    }, [](bool published) {
        virtualEsp::board.reset(ESP_RST_POWERON);
        RuntimeSnapshot recovered;
        return loadRuntime(recovered) && recovered.on == published &&
            recovered.numBins == (published ? 2 : 5);
    });
    LittleFS = {};
    StagedState edit{};
    nowMs = UINT32_MAX - 500;
    markRuntimeDirty(edit);
    nowMs += 1000;
    LittleFS.fault = Fault::shortWrite;
    flushRuntimeIfDirty();
    assert(sDirty && LittleFS.commits == 0);
    LittleFS.fault = Fault::none;
    edit.on = true;
    edit.intensity = 0.125f;
    markRuntimeDirty(edit);
    nowMs += 4999;
    flushRuntimeIfDirty();
    assert(sDirty && LittleFS.commits == 0);
    ++nowMs;
    flushRuntimeIfDirty();
    assert(!sDirty && LittleFS.commits == 1);
    assert(loadRuntime(snapshot) && snapshot.on && snapshot.intensity == 0.125f);
    edit.on = false;
    markRuntimeDirty(edit);
    flushRuntimeNow();
    assert(!sDirty && LittleFS.commits == 2);
    const String future = R"({"schemaVersion":9,"on":true})";
    LittleFS.files[kRuntimePath] = future;
    assert(!loadRuntime(snapshot) && !snapshot.on);
    assert(!saveRuntime(snapshot) && LittleFS.files.at(kRuntimePath) == future);
}
