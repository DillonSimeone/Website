#pragma once
#include "Arduino.h"
#include <map>

enum class Fault { none, readOpen, writeOpen, shortWrite, rename };
struct File {
    String* data;
    bool shortWrite;
    size_t index = 0;
    explicit operator bool() const { return data != nullptr; }
    int read() {
        return index < data->size() ? uint8_t((*data)[index++]) : -1;
    }
    size_t readBytes(char* dest, size_t n) {
        size_t count = data->copy(dest, n, index);
        index += count;
        return count;
    }
    size_t print(const String& value) {
        *data = value.substr(0, value.size() / 2);
        virtualEsp::board.checkpoint("fs:partial");
        if (!shortWrite) {
            *data = value;
        }
        virtualEsp::board.checkpoint("fs:write");
        return data->size();
    }
    size_t write(uint8_t value) {
        return write(&value, 1);
    }
    size_t write(const uint8_t* bytes, size_t count) {
        const size_t written = data->write(bytes, shortWrite ? count / 2 : count);
        virtualEsp::board.checkpoint("fs:chunk");
        return written;
    }
    // Directory enumeration is outside the settings fixture.
    bool isDirectory() const { std::abort(); }
    File openNextFile() const { std::abort(); }
    String name() const { std::abort(); }
    String readString() { return *data; }
    void flush() { virtualEsp::board.checkpoint("fs:flush"); }
    void close() {
        data = nullptr;
        virtualEsp::board.checkpoint("fs:close");
    }
};

struct MemoryFS {
    std::map<String, String> files;
    Fault fault = Fault::none;
    int commits = 0;
    bool begin(bool) {
        virtualEsp::board.record("mount");
        return !virtualEsp::board.failMount;
    }
    bool mkdir(const String& path) {
        files.try_emplace(path);
        return true;
    }
    bool exists(const String& path) { return files.count(path) != 0; }
    void remove(const String& path) { files.erase(path); }
    File open(const String& path, const char* mode = "r") {
        virtualEsp::board.record(std::string(mode) + ":" + path);
        if (*mode == 'r') {
            return {exists(path) && fault != Fault::readOpen ? &files[path] : nullptr, false};
        }
        if (fault == Fault::writeOpen) {
            return {nullptr, false};
        }
        files[path].clear();
        virtualEsp::board.checkpoint("fs:open");
        return {&files[path], fault == Fault::shortWrite};
    }
    bool rename(const String& from, const String& to) {
        if (fault == Fault::rename || !exists(from)) {
            return false;
        }
        files[to] = files.at(from);
        remove(from);
        ++commits;
        virtualEsp::board.checkpoint("fs:published");
        return true;
    }
};
inline MemoryFS LittleFS;
