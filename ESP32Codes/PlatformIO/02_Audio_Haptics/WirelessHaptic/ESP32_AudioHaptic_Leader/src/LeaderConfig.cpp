#include <StorageSchema.h>
#include "SettingsFields.h"
#include <Preferences.h>

namespace {
// The original hp keys remain readable until the first bank is committed.
// Never overwrite the selected bank. A single UChar publishes the new one.
constexpr const char* selector = "activeBank";
constexpr const char* banks[] = {"hp", "hp_a", "hp_b"};

uint8_t selectedBank(Preferences& root) {
    return root.isKey(selector) ? root.getUChar(selector, 255) : 0;
}

void readFields(Preferences& preferences, Config& config) {
    for (const auto& field : floatFields) {
        config.*field.member = field.bounded(preferences.getFloat(field.storageKey, config.*field.member));
    }
    for (const auto& field : intFields) {
        config.*field.member = field.bounded(preferences.getInt(field.storageKey, config.*field.member));
    }
    for (const auto& field : byteFields) {
        config.*field.member = field.bounded(preferences.getUChar(field.storageKey, config.*field.member));
    }
    for (const auto& field : boolFields) {
        config.*field.member = field.bounded(preferences.getBool(field.storageKey, config.*field.member));
    }
}

bool writeFields(Preferences& preferences, const Config& config) {
    for (const auto& field : floatFields) {
        if (!preferences.putFloat(field.storageKey, config.*field.member)) {
            return false;
        }
    }
    for (const auto& field : intFields) {
        if (!preferences.putInt(field.storageKey, config.*field.member)) {
            return false;
        }
    }
    for (const auto& field : byteFields) {
        if (!preferences.putUChar(field.storageKey, config.*field.member)) {
            return false;
        }
    }
    for (const auto& field : boolFields) {
        if (!preferences.putBool(field.storageKey, config.*field.member)) {
            return false;
        }
    }
    return true;
}
} // namespace

void loadConfig(Config& config) {
    Preferences root;
    if (!storageSchema::open(root, banks[0], true, 1)) {
        return;
    }
    const auto active = selectedBank(root);
    if (active == 0) {
        readFields(root, config);
    } else if (active <= 2) {
        Preferences bank;
        if (storageSchema::open(bank, banks[active], true, 1)) {
            readFields(bank, config);
            bank.end();
        }
    }
    root.end();
}

bool saveConfig(const Config& config) {
    Preferences root;
    if (!storageSchema::open(root, banks[0], false, 1)) {
        return false;
    }
    const auto active = selectedBank(root);
    Preferences bank;
    if (active > 2 || (active && !storageSchema::open(bank, banks[active], true, 1))) {
        root.end();
        return false;
    }
    if (active) {
        bank.end();
    }
    const uint8_t next = active == 1 ? 2 : 1;
    bool saved = false;
    if (storageSchema::open(bank, banks[next], false, 1)) {
        saved = writeFields(bank, config);
        bank.end();
        if (saved) {
            saved = root.putUChar(selector, next) == sizeof(next);
        }
    }
    root.end();
    return saved;
}
