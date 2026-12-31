#include <Arduino.h>
#include <WiFi.h>
#include <DNSServer.h>
#include <WebServer.h>
#include <ESPmDNS.h>

#include "../../00_SharedCode/PortalSession/src/StationStartup.h"

// Router credentials (STA mode)
const char* sta_ssid = "SonOfPaulSwift";
const char* sta_pass = "thankyou";

// Access Point credentials (fallback)
const char* ap_ssid = "ESP32-AP";
const char* ap_pass = "12345678";

// PWM channel pins
int pwmPins[4] = {12, 13, 14, 15};

void writeChannel(int channel, int duty) {
    analogWrite(pwmPins[channel], duty);
}

#include "../shared/PwmPortal.h"

void setup() {
    Serial.begin(115200);
    for (int i = 0; i < 4; ++i) {
        pinMode(pwmPins[i], OUTPUT);
        writeChannel(i, 0);
    }
    startPortal();
}

void loop() {
    portalSession::service(dnsServer, server);
}
