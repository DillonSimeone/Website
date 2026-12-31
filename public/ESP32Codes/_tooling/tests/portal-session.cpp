#include <PortalSession.h>
#include <cassert>
#include <cstring>
#include <initializer_list>

struct Fake {
    uint32_t time = UINT32_MAX - 10;
    int attempts = 0;
    int polls = 0;
    int connectAt = 2;
    bool configured = true;
    bool started = false;
    void begin(const char*, const char*) { ++attempts; }
    uint32_t nowMs() { return time; }
    bool connected() { return polls == connectAt; }
    void wait(uint32_t ms) {
        ++polls;
        time += ms;
    }
    bool softAPConfig(int ip, int gateway, int) { return ip == gateway && configured; }
    bool start(int port, const char* match, int ip) {
        started = true;
        return port == 53 && !strcmp(match, "*") && ip == 1;
    }
    void processNextRequest() { ++polls; }
    void handleClient() { ++attempts; }
};

int main() {
    Fake fake;
    assert(!portalSession::join(fake, fake, "", "", 50, 10));
    assert(!portalSession::join(fake, fake, "lab", "", 50, 0));
    assert(!fake.attempts);
    assert(portalSession::join(fake, fake, "lab", "", 50, 10));
    assert(fake.time == 9);
    fake.connectAt = -1;
    assert(!portalSession::join(fake, fake, "lab", "", 25, 10));
    assert(fake.time == 34);
    fake.configured = false;
    assert(!portalSession::captive(fake, fake, 1, 0) && !fake.started);
    fake.configured = true;
    assert(portalSession::captive(fake, fake, 1, 0));
    portalSession::service(fake, fake);
    assert(fake.attempts == 3 && fake.polls == 6);
    int field = 10;
    for (const char* invalid : {"", "-1", "0x", "4", "9999999999999"}) {
        assert(!portalSession::field(invalid, 0, 3, field));
        assert(field == 10);
    }
    assert(portalSession::field("3", 0, 3, field) && field == 3);
    assert(portalSession::field("255", 0, 255, field) && field == 255);
    assert(!portalSession::field("99", 100, 10000, field));
    assert(portalSession::field("10000", 100, 10000, field));
}
