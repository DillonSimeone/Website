#include <FieldTrace.h>
#include "BleServer.h"
#include "StateApi.h"
#include "../hal/PinSanity.h"
#include "../core/Engine.h"
#include "../core/PatternRegistry.h"
#include "../core/RuntimeStore.h"
#include <ArduinoJson.h>

namespace haxel::web {

void BleServer::processWrite_(const char* data, size_t len) {
    if (!data || len == 0) return;
    JsonDocument doc;
    DeserializationError err = deserializeJson(doc, data, len);
    if (err) {
        log_e("BLE JSON parse error: %s", err.c_str());
        C3_TRACE(Serial.printf("[CTRL] BLE JSON parse error: %s\n", err.c_str()));
        return;
    }

    const char* type = doc["type"] | "";
    if (strcmp(type, "sync-request") == 0) {
        C3_TRACE(Serial.println("[CTRL] BLE sync requested (config + state)"));
        configSyncPending_ = true;
        stateSyncPending_ = true;
        binsSyncPending_ = true;
        // Deferred to housekeepingTask via pump() — never notify() inside Bluedroid callback!
        return;
    } else if (strcmp(type, "config-start") == 0) {
        configWriteInProgress_ = true;
        configWriteNeedsReboot_ = false;
        pendingKnobCount_ = 0;
        pendingKnobsUpdated_ = false;
        C3_TRACE(Serial.println("[CTRL] BLE config upload started"));
        return;
    } else if (strcmp(type, "config-complete") == 0) {
        if (configWriteInProgress_) {
            if (pendingKnobsUpdated_) {
                config_->setKnobs(pendingKnobs_, pendingKnobCount_);
                configWriteNeedsReboot_ = true;
                pendingKnobCount_ = 0;
                pendingKnobsUpdated_ = false;
            }
            config_->setFirstRunComplete();
            config_->save();
            C3_TRACE(Serial.println("[CTRL] BLE config upload complete"));
            if (configWriteNeedsReboot_) {
                requestDeferredReboot(300);

            }
            configWriteInProgress_ = false;
        }
        return;
    } else if (strcmp(type, "config") == 0 && doc["section"].is<const char*>()) {
        applyConfigSection_(doc);
    } else if (strcmp(type, "state") == 0) {
        if (doc["patch"].is<JsonObjectConst>()) {
            applyStatePatch(doc["patch"].as<JsonObjectConst>(), engine_, config_);
        }
    } else if (strcmp(type, "config") == 0) {
        if (doc["patch"].is<JsonObjectConst>()) {
            JsonObjectConst patch = doc["patch"].as<JsonObjectConst>();
            applyConfigPatch(patch, config_, engine_, true);
            if (configPatchNeedsReboot(patch)) {
                config_->save();
                requestDeferredReboot(300);
            }
        }
    } else if (strcmp(type, "custom-pattern") == 0) {
        acceptPattern_(doc);
    } else if (strcmp(type, "custom-pattern-delete") == 0) {
        const char* id = doc["id"] | "";
        String delErr;
        if (!deleteCustomPattern(id, delErr, engine_)) {
            C3_TRACE(Serial.printf("[CTRL] BLE custom-pattern-delete failed: %s\n", delErr.c_str()));
        }
    } else {
        C3_TRACE(Serial.printf("[CTRL] BLE unknown type '%s'\n", type));
    }
}

void BleServer::applyConfigSection_(JsonDocument& doc) {
    const char* section = doc["section"];
    JsonDocument patchDoc;
    JsonObject patch = patchDoc.to<JsonObject>();

    if (strcmp(section, "identity") == 0 && doc["data"].is<JsonObjectConst>()) {
        JsonObjectConst data = doc["data"].as<JsonObjectConst>();
        if (data["apSsid"].is<const char*>()) patch["apSsid"] = data["apSsid"];
        if (data["hostname"].is<const char*>()) patch["hostname"] = data["hostname"];
        if (data["meshRole"].is<int>()) patch["meshRole"] = data["meshRole"];
    } else if (strcmp(section, "driver") == 0 && doc["data"].is<JsonObjectConst>()) {
        JsonObjectConst data = doc["data"].as<JsonObjectConst>();
        JsonObject d = patch["driver"].to<JsonObject>();
        if (data["kind"].is<int>()) d["kind"] = data["kind"];
        if (data["pins"].is<JsonArrayConst>()) d["pins"] = data["pins"];
        if (data["sda"].is<int>()) d["sda"] = data["sda"];
        if (data["scl"].is<int>()) d["scl"] = data["scl"];
        if (data["pwmHz"].is<int>()) d["pwmHz"] = data["pwmHz"];
        if (data["flags"].is<uint32_t>()) d["flags"] = data["flags"];
        if (data["channelEnabled"].is<JsonArrayConst>()) {
            patch["channelEnabled"] = data["channelEnabled"];
        }
    } else if (strcmp(section, "knobs") == 0 && doc["data"].is<JsonArrayConst>()) {
        patch["knobs"] = doc["data"];
        pendingKnobCount_ = 0;
        pendingKnobsUpdated_ = false;
    } else if (strcmp(section, "knob") == 0 && doc["data"].is<JsonObjectConst>()) {
        JsonObjectConst k = doc["data"].as<JsonObjectConst>();
        if (configWriteInProgress_) {
            if (pendingKnobCount_ < Config::kMaxKnobs) {
                pendingKnobs_[pendingKnobCount_].enabled = k["enabled"] | true;
                pendingKnobs_[pendingKnobCount_].pin     = k["pin"]     | -1;
                pendingKnobs_[pendingKnobCount_].param   = (const char*)(k["param"] | "none");
                pendingKnobCount_++;
                pendingKnobsUpdated_ = true;
            }
            return;
        }
        JsonArray ka = patch["knobs"].to<JsonArray>();
        ka.add(k);
    } else if (strcmp(section, "oled") == 0 && doc["data"].is<JsonObjectConst>()) {
        JsonObjectConst data = doc["data"].as<JsonObjectConst>();
        patch["oled"] = data;
        if (data["eStopPin"].is<int>()) {
            patch["eStopPin"] = data["eStopPin"];
        }
    } else if (doc["data"].is<JsonObjectConst>()) {
        patch[section] = doc["data"];
    } else {
        C3_TRACE(Serial.printf("[CTRL] BLE config section '%s' rejected: bad data\n", section));
        return;
    }

    if (!configWriteInProgress_) configWriteInProgress_ = true;
    JsonObjectConst patchConst = patch;
    applyConfigPatch(patchConst, config_, engine_, false);
    if (configPatchNeedsReboot(patchConst)) {
        configWriteNeedsReboot_ = true;
    }
    C3_TRACE(Serial.printf("[CTRL] BLE config section '%s' applied\n", section));
}

void BleServer::acceptPattern_(JsonDocument& doc) {
    if ((!doc["seq"].isNull() && !doc["seq"].is<int>()) ||
        (!doc["total"].isNull() && !doc["total"].is<int>())) {
        upload_.reset();
        return;
    }
    const auto result = upload_.accept(doc["id"] | "", doc["name"] | "",
                                       doc["code"].as<const char*>(),
                                       doc["seq"] | 0, doc["total"] | 1);
    if (result == UploadResult::Rejected) {
        C3_TRACE(Serial.println("[CTRL] BLE custom-pattern rejected"));
        return;
    }
    if (result == UploadResult::Pending) {
        return;
    }
    String upsertErr;
    if (!upsertCustomPattern(upload_.id(), upload_.name(), upload_.code(), upsertErr, engine_)) {
        C3_TRACE(Serial.printf("[CTRL] BLE custom-pattern failed: %s\n", upsertErr.c_str()));
    } else if (engine_) {
        // Activate the pattern we just uploaded (studio draft or saved custom_*).
        core::StagedState s;
        engine_->copyState(s);
        core::IPattern* p = core::PatternRegistry::instance().find(upload_.id());
        if (p) {
            s.pattern = p;
            s.on = true;
            engine_->stageState(s);
            core::markRuntimeDirty(s);
            C3_TRACE(Serial.printf("[CTRL] BLE auto-selected pattern '%s'\n", upload_.id()));
        }
    }
    upload_.reset();
}

} // namespace haxel::web
