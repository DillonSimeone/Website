#include <FaultCampaign.h>
#include "core/Config.cpp"
using virtualEsp::board;

namespace haxel::app {
    Config gConfig;
    void beginSystem() { Serial.begin(115200); }
    void beginHardware() { board.record("driver"); }
    void beginTransport() { board.record("transport"); }
    void startTasks() { board.record("tasks"); }
}
#include "app/Boot.h"

int main() {
    using namespace haxel::app;
    virtualEsp::campaign("haxel-config", "fs:published", [] {
        LittleFS = {};
        board.reset(ESP_RST_POWERON);
        gConfig = {};
        assert(boot());
        gConfig.setEStopPin(3);
        assert(gConfig.save());
    }, [] {
        gConfig.setEStopPin(4);
        gConfig.setHostname("new");
        assert(gConfig.save());
    }, [](bool published) {
        board.reset(ESP_RST_POWERON);
        gConfig = {};
        return boot() && !LittleFS.exists("/config.json.tmp") &&
            gConfig.eStopPin() == (published ? 4 : 3) &&
            gConfig.hostname() == (published ? "new" : "haxel");
    });
    LittleFS = {};
    gConfig = {};
    board.reset(ESP_RST_POWERON);
    assert(boot());
    assert((board.events == std::vector<std::string>{"reset", "serial", "mount",
        "r:/config.json", "w:/config.json.tmp", "driver", "transport", "tasks"}));
    gConfig.setEStopPin(4);
    assert(gConfig.save());
    board.reset(ESP_RST_SW);
    gConfig = {};
    assert(boot() && gConfig.eStopPin() == 4);
    assert(LittleFS.commits == 2);
    board.reset(ESP_RST_TASK_WDT);
    board.failMount = true;
    assert(!boot() && board.events.back() == "mount");
    for (const char* marker : {"2", "0", "null", "true", "1.5", "\"1\""}) {
        board.reset(ESP_RST_SW);
        gConfig = {};
        const String data = String("{\"schemaVersion\":") + marker + "}";
        LittleFS.files["/config.json"] = data;
        assert(!boot() && board.events.back() == "r:/config.json");
        assert(!gConfig.save() && LittleFS.files.at("/config.json") == data);
    }
}
