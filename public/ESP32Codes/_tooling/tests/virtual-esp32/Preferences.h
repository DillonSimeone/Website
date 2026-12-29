#pragma once
#include "VirtualEsp32.h"

class Preferences {
    std::string space;
    unsigned generation = 0;
    bool locked = true;

    bool active() const {
        return !space.empty() && generation == virtualEsp::board.generation;
    }

    template<class T> T get(const char* key, T fallback) const {
        if (isKey(key)) {
            const auto& field = virtualEsp::board.nvs.at(space).at(key);
            if (const auto* value = std::get_if<T>(&field)) {
                return *value;
            }
        }
        return fallback;
    }

    template<class T> size_t put(const char* key, T value) {
        auto& board = virtualEsp::board;
        if (!active() || locked || board.failNvsWrite) {
            return 0;
        }
        board.nvs[space][key] = value;
        board.record("write:" + space + "/" + key);
        board.checkpoint("nvs:" + space + "/" + key);
        return sizeof(T);
    }

public:
    bool begin(const char* name, bool readOnly) {
        auto& board = virtualEsp::board;
        if (active() || board.failNvsOpen || (readOnly && !board.nvs.count(name))) {
            return false;
        }
        generation = board.generation;
        space = name;
        locked = readOnly;
        board.nvs.try_emplace(space);
        board.record("nvs:" + space);
        return true;
    }
    void end() { space.clear(); }
    bool isKey(const char* key) const {
        return active() && virtualEsp::board.nvs.at(space).count(key);
    }
    uint8_t getUChar(const char* key, uint8_t fallback) const { return get(key, fallback); }
    size_t putUChar(const char* key, uint8_t value) { return put(key, value); }
    uint16_t getUShort(const char* key, uint16_t fallback) const { return get(key, fallback); }
    size_t putUShort(const char* key, uint16_t value) { return put(key, value); }
    uint32_t getUInt(const char* key, uint32_t fallback) const { return get(key, fallback); }
    size_t putUInt(const char* key, uint32_t value) { return put(key, value); }
    int getInt(const char* key, int fallback) const { return get(key, fallback); }
    size_t putInt(const char* key, int value) { return put(key, value); }
    bool getBool(const char* key, bool fallback) const { return get(key, fallback); }
    size_t putBool(const char* key, bool value) { return put(key, value); }
    float getFloat(const char* key, float fallback) const { return get(key, fallback); }
    size_t putFloat(const char* key, float value) { return put(key, value); }
};
