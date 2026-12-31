#pragma once

// Ember uses a single translation unit. Preserve setup and handler precedence.
#include "portal/Network.h"
#include "portal/CaptivePortal.h"
#include "portal/Status.h"
#include "portal/LiveControls.h"
#include "portal/SocketSettings.h"
#include "portal/SocketCommands.h"
#include "portal/SocketTransport.h"
#include "portal/ReadRoutes.h"
#include "portal/ControlRoutes.h"
#include "portal/OtaRoutes.h"

static void startPortal() {
#if defined(CONFIG_IDF_TARGET_ESP32C3)
    server.addHandler(new rejuvenation::Observer());
#endif
    ws.onEvent(onWsEvent);
    server.addHandler(&ws);
    registerPortalPages();
    registerReadRoutes();
    registerControlRoutes();
    registerOtaRoutes();
    server.onNotFound([](AsyncWebServerRequest* r) {
        if (settings.captive && g_apMode && !r->url().startsWith("/api/") && r->url() != "/ws") {
            sendPortalRedirect(r);
        } else {
            r->send(404, "text/plain", "not found");
        }
    });
    server.begin();
}
