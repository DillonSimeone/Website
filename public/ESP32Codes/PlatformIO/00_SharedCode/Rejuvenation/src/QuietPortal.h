#pragma once
#include <ESPAsyncWebServer.h>
#include <atomic>

namespace rejuvenation {

// First handler observes requests but leaves dispatch to the real routes.
// The two AsyncWebServer versions differ in const qualification.
class Observer : public AsyncWebHandler {
    static std::atomic<bool>& activity() {
        static std::atomic<bool> seen{false};
        return seen;
    }
public:
    bool canHandle(AsyncWebServerRequest*) const {
        activity().store(true);
        return false;
    }
    bool canHandle(AsyncWebServerRequest* request) {
        return static_cast<const Observer*>(this)->canHandle(request);
    }
    static bool recent() { return activity().exchange(false); }
};
}
