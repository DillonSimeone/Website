#pragma once
#include "Arduino.h"
enum { WIFI_STA, WL_CONNECTED };
struct Station {
    bool online = false;
    int retries = 0;
    int status() { return online ? WL_CONNECTED : 0; }
    void reconnect() { ++retries; }
    void persistent(bool) {}
    void setSleep(bool) {}
    void setAutoReconnect(bool) {}
    void setHostname(const char*) {}
    void mode(int) {}
    void begin(const char*, const char*) {}
    Station& localIP() { return *this; }
    String toString() { return "192.0.2.1"; }
    int scanNetworks(bool, bool) { return 0; }
    int RSSI(int) { return 0; }
    int channel(int) { return 0; }
    String SSID(int) { return ""; }
    void scanDelete() {}
};
inline Station WiFi;
