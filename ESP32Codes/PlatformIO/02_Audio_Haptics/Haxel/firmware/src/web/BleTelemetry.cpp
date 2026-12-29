#include "BleServer.h"
#include <BleNotifications.h>
#include "StateApi.h"
#include "../hal/PinSanity.h"
#include "../core/Engine.h"
#include "../core/PatternRegistry.h"
#include "../core/RuntimeStore.h"
#include "../core/StatusLed.h"
#include <ArduinoJson.h>

namespace haxel::web {

void BleServer::broadcastState() {
#if HAXEL_BLE_V4
    if (!deviceConnected_ || !txChar_ || !engine_ || configSyncInProgress_) return;
#else
    if (!deviceConnected_ || !pTxCharacteristic_ || !engine_ || configSyncInProgress_) return;
#endif

    core::StagedState s;
    engine_->copyState(s);

    auto round3 = [](float v) -> double {
        return round((double)v * 1000.0) / 1000.0;
    };

    JsonDocument doc;
    doc["type"] = "state";
    auto data = doc["data"].to<JsonObject>();
    data["on"] = s.on;
    data["mute"] = s.mute;
    data["intensity"] = round3(s.intensity);
    data["speed"] = round3(s.speed);
    data["freq"] = round((double)s.freq * 10.0) / 10.0;
    char patId[32] = "";
    core::PatternRegistry::instance().copyIdIfValid(s.pattern, patId, sizeof(patId));
    data["pattern"] = patId;
    data["startupFloor"] = round3(s.startupFloor);
    data["audioReactive"] = s.audioReactive;
    uint8_t nb = (s.numBins < 1) ? 1 : (s.numBins > 5 ? 5 : s.numBins);
    data["numBins"] = nb;
    auto ch = data["channels"].to<JsonArray>();
    for (int i = 0; i < s.channelCount && i < 8; ++i) {
        ch.add(s.channels[i].on);
    }

    notifyJson_(doc);
}

void BleServer::broadcastChannels() {
#if HAXEL_BLE_V4
    if (!deviceConnected_ || !txChar_ || !engine_ || configSyncInProgress_) return;
#else
    if (!deviceConnected_ || !pTxCharacteristic_ || !engine_ || configSyncInProgress_) return;
#endif

    core::StagedState s;
    engine_->copyState(s);

    auto round3 = [](float v) -> double {
        return round((double)v * 1000.0) / 1000.0;
    };

    const int total = (s.channelCount < 1) ? 1 : (s.channelCount > 8 ? 8 : s.channelCount);
    for (int offset = 0; offset < total; offset += 4) {
        JsonDocument doc;
        doc["type"] = "ch";
        doc["offset"] = offset;
        auto arr = doc["data"].to<JsonArray>();
        for (int i = offset; i < total && i < offset + 4; ++i) {
            auto c = arr.add<JsonObject>();
            const auto& cs = s.channels[i];
            c["on"] = cs.on;
            c["sy"] = cs.synced;
            c["in"] = round3(cs.intensity);
            c["sp"] = round3(cs.speed);
            c["fl"] = round3(cs.startupFloor);
            c["ce"] = round3(cs.ceiling);
            char patId[32] = "";
            if (cs.patternOverride) {
                core::PatternRegistry::instance().copyIdIfValid(cs.patternOverride, patId, sizeof(patId));
            }
            c["pa"] = patId;
        }
        notifyJson_(doc);
        delay(20);
    }
}

void BleServer::broadcastBins() {
#if HAXEL_BLE_V4
    if (!deviceConnected_ || !txChar_ || !engine_ || configSyncInProgress_) return;
#else
    if (!deviceConnected_ || !pTxCharacteristic_ || !engine_ || configSyncInProgress_) return;
#endif

    core::StagedState s;
    engine_->copyState(s);

    JsonDocument doc;
    doc["type"] = "bins";
    auto data = doc["data"].to<JsonObject>();
    uint8_t nb = (s.numBins < 1) ? 1 : (s.numBins > 5 ? 5 : s.numBins);
    data["numBins"] = nb;
    auto divs = data["dividers"].to<JsonArray>();
    for (int i = 0; i < nb - 1 && i < 4; ++i) {
        divs.add(s.dividers[i]);
    }
    auto binPats = data["binPatterns"].to<JsonArray>();
    for (int i = 0; i < nb && i < 5; ++i) {
        binPats.add(s.binPatterns[i]);
    }

    notifyJson_(doc);
}

void BleServer::notifyJson_(JsonDocument& doc) {
#if HAXEL_BLE_V4
    if (!deviceConnected_ || !txChar_) return;
#else
    if (!deviceConnected_ || !pTxCharacteristic_) return;
#endif

    String body;
    serializeJson(doc, body);
#if HAXEL_BLE_V4
    bleNotifications::publish(txChar_, body);
#else
    bleNotifications::publish(*pTxCharacteristic_, body.c_str());
#endif
    const char* type = doc["type"] | "";
    if (strncmp(type, "config", 6) == 0) {
        delay(60); // Keep the multi-part config burst from overrunning BLE queues.
    } else if (strcmp(type, "bins") == 0) {
        delay(25);
    }
}

void BleServer::broadcastConfig() {
#if HAXEL_BLE_V4
    if (!deviceConnected_ || !txChar_ || !config_) return;
#else
    if (!deviceConnected_ || !pTxCharacteristic_ || !config_) return;
#endif
    configSyncInProgress_ = true;

    {
        JsonDocument doc;
        doc["type"] = "config-start";
        notifyJson_(doc);
    }
    {
        JsonDocument doc;
        doc["type"] = "config";
        doc["section"] = "identity";
        auto data = doc["data"].to<JsonObject>();
        data["apSsid"] = config_->apSsid();
        data["hostname"] = config_->hostname();
        data["meshRole"] = (int)config_->meshRole();
        notifyJson_(doc);
    }
    {
        JsonDocument doc;
        doc["type"] = "config";
        doc["section"] = "driver";
        auto data = doc["data"].to<JsonObject>();
        config_->driverToJson(data, false);
        auto chEn = data["channelEnabled"].to<JsonArray>();
        for (size_t i = 0; i < Config::kMaxChannels; ++i) chEn.add(config_->channelEnabled(i));
        notifyJson_(doc);
    }
    {
        JsonDocument doc;
        doc["type"] = "config";
        doc["section"] = "audio";
        config_->audioToJson(doc["data"].to<JsonObject>());
        notifyJson_(doc);
    }
    {
        JsonDocument doc;
        doc["type"] = "config";
        doc["section"] = "led";
        config_->ledToJson(doc["data"].to<JsonObject>());
        notifyJson_(doc);
    }
    if (config_->knobCount() == 0) {
        JsonDocument doc;
        doc["type"] = "config";
        doc["section"] = "knobs";
        doc["data"].to<JsonArray>();
        notifyJson_(doc);
    } else {
        for (size_t i = 0; i < config_->knobCount(); ++i) {
            JsonDocument doc;
            doc["type"] = "config";
            doc["section"] = "knob";
            auto data = doc["data"].to<JsonObject>();
            const auto& knob = config_->knob(i);
            data["enabled"] = knob.enabled;
            data["pin"] = knob.pin;
            data["param"] = knob.param;
            notifyJson_(doc);
        }
    }
    {
        JsonDocument doc;
        doc["type"] = "config";
        doc["section"] = "oled";
        auto data = doc["data"].to<JsonObject>();
        config_->oledToJson(data);
        data["eStopPin"] = config_->eStopPin();
        notifyJson_(doc);
    }
    {
        JsonDocument doc;
        doc["type"] = "config";
        doc["section"] = "pins";
        auto data = doc["data"].to<JsonObject>();
        int maxPin = haxel::hal::getChipMaxPin();
        data["maxPin"] = maxPin;
        auto unavail = data["unavail"].to<JsonArray>();
        for (int p = 0; p <= maxPin; ++p) {
            const char* reason = haxel::hal::getPinConflictReason((int8_t)p, *config_);
            if (reason) {
                auto u = unavail.add<JsonObject>();
                u["p"] = p;
                u["r"] = reason;
            }
        }
        notifyJson_(doc);
    }
    {
        JsonDocument doc;
        doc["type"] = "config-complete";
        notifyJson_(doc);
    }
    configSyncInProgress_ = false;
}

} // namespace haxel::web
