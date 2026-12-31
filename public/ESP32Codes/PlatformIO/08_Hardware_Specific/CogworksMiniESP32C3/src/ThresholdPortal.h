#pragma once
#include <PortalSession.h>
#include <WiFi.h>
#include <WebServer.h>
#include <DNSServer.h>
#include "Motors.h"
DNSServer dnsServer;
WebServer server(80);


// serve the settings page
void handleRoot() {
    String html = "<html><body><h2>Audio Thresholds</h2>";
    for (int i = 0; i < sizeof(motorPins)/sizeof(motorPins[0]); i++) {
        html += "Pin " + String(motorPins[i]) + ": "
                  + "<input type='range' min='100' max='10000' step='50'"
                  + " value='" + String(motorThresholds[i]) + "'"
                  + " onchange='upd(" + String(i) + ", this.value)'>"
                  + "<span id='v" + String(i) + "'>" + String(motorThresholds[i]) + "</span><br>";
    }
    html += R"rawliteral(
        <script>
            function upd(idx,val) {
                document.getElementById('v'+idx).innerText = val;
                fetch(`/set?index=${idx}&value=${val}`);
            }
        </script>
        </body></html>
    )rawliteral";
    server.send(200, "text/html", html);
}

// update thresholds
void handleSet() {
    int index;
    int value;
    if (!portalSession::field(server.arg("index").c_str(), 0, 3, index) ||
        !portalSession::field(server.arg("value").c_str(), 100, 10000, value)) {
        server.send(400, "text/plain", "invalid index or threshold");
        return;
    }
    motorThresholds[index] = value;
    server.send(200, "text/plain", "OK");
}

// catch-all to force redirect to root
void handleNotFound(){
    server.sendHeader("Location", "http://"+WiFi.softAPIP().toString(), true);
    server.send(302, "text/plain", "");
}

void setupCaptivePortal() {
    // configure AP IP to avoid clients grabbing random
    IPAddress apIP(192,168,4,1), netMsk(255,255,255,0);
    WiFi.softAP("ESP32-Cogwork-Controller");
    delay(100);
    if (!portalSession::captive(WiFi, dnsServer, apIP, netMsk)) {
        Serial.println("AP or captive DNS failed");
    }

    server.on("/", handleRoot);
    server.on("/set", handleSet);
    server.onNotFound(handleNotFound);
    server.begin();
}

void updateWebPortal() {
    portalSession::service(dnsServer, server);
}
