#pragma once
#include <stdint.h>

namespace portalSession {

// For synchronous startup only. Callers select credentials and the AP fallback.
template<class Wifi, class Runtime>
bool join(Wifi& wifi, Runtime& runtime, const char* ssid, const char* pass,
          uint32_t timeoutMs, uint32_t intervalMs) {
    if (!ssid || !*ssid || !intervalMs) {
        return false;
    }
    wifi.begin(ssid, pass);
    const uint32_t startMs = runtime.nowMs();
    while (!runtime.connected()) {
        const uint32_t elapsedMs = runtime.nowMs() - startMs;
        if (elapsedMs >= timeoutMs) {
            return false;
        }
        const uint32_t remainingMs = timeoutMs - elapsedMs;
        runtime.wait(intervalMs < remainingMs ? intervalMs : remainingMs);
    }
    return true;
}

template<class Wifi, class Dns, class Address>
bool captive(Wifi& wifi, Dns& dns, Address ip, Address mask) {
    return wifi.softAPConfig(ip, ip, mask) && dns.start(53, "*", ip);
}

template<class Dns, class Http>
void service(Dns& dns, Http& http) {
    dns.processNextRequest();
    http.handleClient();
}

// Parse whole unsigned decimal fields. Never route malformed input to channel zero.
inline bool field(const char* text, int low, int high, int& value) {
    if (!text || !*text || low < 0 || high < low) {
        return false;
    }
    int n = 0;
    for (; *text; ++text) {
        const int digit = *text - '0';
        if (digit < 0 || digit > 9 || digit > high || n > (high - digit) / 10) {
            return false;
        }
        n = n * 10 + digit;
    }
    if (n < low) {
        return false;
    }
    value = n;
    return true;
}

} // namespace portalSession
