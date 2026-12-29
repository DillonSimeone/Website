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
    const String future = R"({"schemaVersion":9,"on":true})";
    LittleFS.files[kRuntimePath] = future;
    assert(!loadRuntime(snapshot) && !snapshot.on);
    assert(!saveRuntime(snapshot) && LittleFS.files.at(kRuntimePath) == future);
}
