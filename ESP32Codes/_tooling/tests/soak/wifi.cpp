#include <WifiPortalLite.cpp>
#include <StationStartup.h>

int main() {
    shared_wifi::StaMonitor ember;
    auto service = [&] {
        ember.service(millis(), "lab", "ember", true, false);
    };
    WiFi.online = true;
    service();
    constexpr uint64_t dayMs = 86400000;
    for (int cycle = 0; cycle < 10; ++cycle) {
        WiFi.online = false;
        const int before = WiFi.retries;
        for (int retry = 0; retry < 30 * 5760; ++retry) {
            service();
            assert(WiFi.retries == before + retry + 1);
            delay(14999);
            service();
            assert(WiFi.retries == before + retry + 1);
            delay(1);
        }
        // WebFastLed explicitly attempts a join, then falls back to AP.
        assert(!portalSession::startStation("lab", "", 10000, 500));
        WiFi.online = true;
        assert(portalSession::startStation("lab", "", 10000, 500));
        service();
        service();
        assert(ember.wasConnected());
        assert(MDNS.starts == cycle + 2 && ArduinoOTA.starts == cycle + 2);
        uptime.advanceTo((cycle + 1) * 40 * dayMs);
    }
    printf("WiFi soak: 400 days, 10 recoveries, %d scheduled retries\n", WiFi.retries);
}
