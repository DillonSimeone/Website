#pragma once
#include "../virtual-esp32/UptimeClock.h"
#include <string>
#include <cstring>
#include <vector>
#include <deque>
#include <algorithm>

inline virtualEsp::UptimeClock uptime;
inline uint32_t millis() { return uptime.millis32(); }
inline void delay(uint32_t ms) { uptime.advance(ms); }
using String = std::string;
struct Log {
    void println() {}
    void printf(const char*, ...) {}
    template<class T> void println(T) {}
    template<class T> void print(T) {}
};
inline Log Serial;
