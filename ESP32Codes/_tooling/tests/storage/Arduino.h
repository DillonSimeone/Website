#pragma once
#include <algorithm>
#include <cassert>
#include <cmath>
#include <cstdint>
#include <cstring>
#include <string>
#include <vector>

struct String : std::string {
    using std::string::string;
    String() = default;
    String(const std::string& s) : std::string(s) {}
    bool endsWith(const String& suffix) const {
        return size() >= suffix.size() && compare(size()-suffix.size(), suffix.size(), suffix) == 0;
    }
    String substring(size_t start, size_t end) const { return substr(start, end-start); }
    bool isEmpty() const { return empty(); }
    char charAt(size_t i) const { return at(i); }
    void remove(size_t i) { erase(i); }
    bool startsWith(const char* s) const { return find(s) == 0; }
    void trim() {
        erase(0, find_first_not_of(" "));
        erase(find_last_not_of(" ") + 1);
    }
    size_t write(uint8_t value) {
        push_back(static_cast<char>(value));
        return 1;
    }
    size_t write(const uint8_t* data, size_t n) {
        append(reinterpret_cast<const char*>(data), n);
        return n;
    }
};
#include "VirtualEsp32.h"
#define log_w(...) ((void)0)
#define log_e(...) ((void)0)
#define log_i(...) ((void)0)
