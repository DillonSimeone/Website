#pragma once
struct Discovery {
    int starts = 0;
    void end() {}
    bool begin(const char*) {
        ++starts;
        return true;
    }
    void addService(const char*, const char*, int) {}
};
inline Discovery MDNS;
