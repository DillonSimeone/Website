#pragma once

static void sendPortalRedirect(AsyncWebServerRequest* request) {
    String url = "http://" + g_apIp.toString() + "/";
    String body = "<!doctype html><html><head><meta http-equiv=\"refresh\" content=\"0;url=" + url +
                  "\"></head><body>Redirecting to <a href=\"" + url + "\">Ember Studio</a>...</body></html>";
    AsyncWebServerResponse* response = request->beginResponse(302, "text/html", body);
    response->addHeader("Location", url);
    response->addHeader("Cache-Control", "no-cache, no-store, must-revalidate");
    response->addHeader("Pragma", "no-cache");
    response->addHeader("Expires", "-1");
    response->addHeader("Connection", "close");
    request->send(response);
}

class CaptiveRequestHandler : public AsyncWebHandler {
public:
    CaptiveRequestHandler() {}
    virtual ~CaptiveRequestHandler() {}

#ifdef EMBER_C6
    bool canHandle(AsyncWebServerRequest *request) const override {
#else
    bool canHandle(AsyncWebServerRequest *request) override {
#endif
        char host[96];
        strlcpy(host, request->host().c_str(), sizeof(host));
        char* colon = strchr(host, ':');
        if (colon) *colon = '\0';
        for (char* p = host; *p; ++p) *p = (char)tolower((unsigned char)*p);
        char localName[80];
        snprintf(localName, sizeof(localName), "%s.local", settings.hostname);
        for (char* p = localName; *p; ++p) *p = (char)tolower((unsigned char)*p);
        char apStr[20];
        strlcpy(apStr, g_apIp.toString().c_str(), sizeof(apStr));
        return strcmp(host, apStr) != 0 &&
               strcmp(host, "192.168.4.1") != 0 &&
               strcmp(host, "ember-audio.local") != 0 &&
               strcmp(host, "ember.local") != 0 &&
               strcmp(host, localName) != 0;
    }

    void handleRequest(AsyncWebServerRequest *request) override {
        sendPortalRedirect(request);
    }
};

static void registerPortalPages() {
    if (settings.captive && g_apMode) {
        server.addHandler(new CaptiveRequestHandler());
        const char* probes[] = {
            "/generate_204", "/gen_204", "/mobile/status.php",
            "/hotspot-detect.html", "/library/test/success.html",
            "/ncsi.txt", "/connecttest.txt", "/redirect", "/fwlink",
            "/success.txt", "/canonical.html", "/kindle-wifi/wifiredirect.html",
            "/check_network_status.txt", "/connectivity-check.html", "/connectivity-check.txt"
        };
        for (const char* path : probes) {
            server.on(path, HTTP_ANY, [](AsyncWebServerRequest* r) { sendPortalRedirect(r); });
        }
    }

    server.on("/", HTTP_GET, [](AsyncWebServerRequest* r) {
        r->send(LittleFS, "/index.html", "text/html");
    });
    server.on("/manual.html", HTTP_GET, [](AsyncWebServerRequest* r) {
        if (LittleFS.exists("/manual.html") || LittleFS.exists("/manual.html.gz"))
            r->send(LittleFS, "/manual.html", "text/html");
        else
            r->redirect("/");
    });
    server.on("/favicon.ico", HTTP_GET, [](AsyncWebServerRequest* r) {
        r->send(204);
    });
    server.on("/demo.json", HTTP_GET, [](AsyncWebServerRequest* r) {
        if (LittleFS.exists("/demo.json") || LittleFS.exists("/demo.json.gz"))
            r->send(LittleFS, "/demo.json", "application/json");
        else
            r->send(200, "application/json", "[]");
    });
}
