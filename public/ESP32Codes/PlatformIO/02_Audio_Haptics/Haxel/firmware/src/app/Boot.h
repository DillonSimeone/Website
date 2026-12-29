#pragma once
#include <LittleFS.h>

namespace haxel::app {

inline bool boot() {
    beginSystem();
    if (!LittleFS.begin(true)) {
        log_e("LittleFS unavailable, startup stopped");
        return false;
    }
    // Only published files are boot candidates. A reset may leave staging files.
    for (const char* path : {"/config.json.tmp", "/runtime.json.tmp", "/patterns.tmp"}) {
        if (LittleFS.exists(path)) {
            LittleFS.remove(path);
        }
    }
    gConfig.load();
    if (gConfig.storageBlocked()) {
        log_e("Settings unreadable or unsupported, startup stopped");
        return false;
    }
    beginHardware();
    beginTransport();
    startTasks();
    return true;
}

} // namespace haxel::app
