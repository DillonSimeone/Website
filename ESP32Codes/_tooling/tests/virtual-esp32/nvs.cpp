#include "FaultCampaign.h"
#include <cassert>
#include <Preferences.h>
#include <StorageSchema.h>
#include "LeaderConfig.cpp"

int main() {
    using virtualEsp::board;
    for (int prior = 0; prior <= 2; ++prior) {
        const char* names[] = {"wireless-legacy", "wireless-a", "wireless-b"};
        virtualEsp::campaign(names[prior], "nvs:hp/activeBank", [prior] {
            board.reset(ESP_RST_POWERON);
            board.nvs.clear();
            board.nvs["hp"]["mg"] = 2.f;
            Config old;
            old.micGain = 2.f;
            for (int i = 0; i < prior; ++i) {
                assert(saveConfig(old));
            }
        }, [] {
            Config next;
            next.micGain = 4.f;
            next.useBandSplitter = true;
            next.motorDutyMax = 150;
            assert(saveConfig(next));
        }, [](bool committed) {
            board.reset(ESP_RST_POWERON);
            Config recovered;
            loadConfig(recovered);
            return recovered.micGain == (committed ? 4.f : 2.f) &&
                recovered.useBandSplitter == committed &&
                recovered.motorDutyMax == (committed ? 150 : 220);
        });
    }
    board.nvs.clear();
    Preferences prefs;
    assert(!storageSchema::open(prefs, "hp", true, 1));
    board.nvs["hp"]["mg"] = 90.f;
    Config config;
    loadConfig(config);
    assert(config.micGain == 5.f && board.nvs["hp"].size() == 1);
    board.failNvsWrite = true;
    saveConfig(config);
    assert(board.nvs["hp"].size() == 1);
    board.failNvsWrite = false;
    config.micGain = 2.f;
    saveConfig(config);
    assert(std::get<uint8_t>(board.nvs.at("hp").at("schemaVersion")) == 1);
    assert(storageSchema::open(prefs, "hp", false, 1));
    board.reset(ESP_RST_SW);
    assert(!prefs.putFloat("mg", 3.f));
    Config reboot;
    loadConfig(reboot);
    assert(reboot.micGain == 2.f);
    board.failNvsOpen = true;
    assert(!storageSchema::open(prefs, "hp", false, 1));
    board.failNvsOpen = false;
    for (auto version : {virtualEsp::Value(uint8_t(2)), virtualEsp::Value(1), virtualEsp::Value(true)}) {
        board.nvs["hp"]["schemaVersion"] = version;
        const auto preserved = board.nvs;
        Config unknown;
        loadConfig(unknown);
        assert(unknown.micGain == Config{}.micGain);
        saveConfig(unknown);
        assert(board.nvs == preserved);
    }
    assert(storageSchema::open(prefs, "other", false, 1));
    assert(prefs.putUShort("netId", 2026));
    prefs.end();
    assert(storageSchema::open(prefs, "other", true, 1));
    assert(!prefs.putUShort("netId", 1) && prefs.getUShort("netId", 0) == 2026);
}
