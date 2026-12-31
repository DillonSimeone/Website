#pragma once
#include "PwmPage.h"

DNSServer dnsServer;
WebServer server(80);
bool inAPmode = false;

void handleRoot(){
    String page = index_html;
    String blocks;
    for(int i=0;i<4;i++){
        blocks += "<div class=\"btn-block\">";
        blocks +=   "<label class=\"button\" id=\"btn" + String(i) + "\">PWM " + String(i) + "</label>";
        blocks +=   "<input type=\"range\" id=\"slider" + String(i) + "\" class=\"slider\" min=\"0\" max=\"255\" value=\"128\">";
        blocks +=   "<label style=\"user-select:none;color:yellow;\">";
        blocks +=     "<input type=\"checkbox\" id=\"audioEn" + String(i) + "\"> Audio reactive";
        blocks +=   "</label>";
        blocks += "</div>";
    }
    page.replace("%BUTTON_SLIDERS%", blocks);
    server.send(200, "text/html", page);
}

void handlePWM() {
    int channel;
    int duty;
    if (!portalSession::field(server.arg("pin").c_str(), 0, 3, channel) ||
        !portalSession::field(server.arg("value").c_str(), 0, 255, duty)) {
        server.send(400, "text/plain", "invalid pin or value");
        return;
    }
    writeChannel(channel, duty);
    server.send(200, "text/plain", "ok");
}

void startPortal() {
    Serial.print("Connecting to Wi-Fi");
    if (portalSession::startStation(sta_ssid, sta_pass, 10000, 250)) {
        Serial.print("STA mode IP: ");
        Serial.print(WiFi.localIP());
        Serial.println(", mDNS: esp32.local");
    } else {
        Serial.println("STA failed, switching to AP");
        WiFi.disconnect(true);
        WiFi.mode(WIFI_AP);
        inAPmode = true;
        if (!WiFi.softAP(ap_ssid, ap_pass) ||
            !portalSession::captive(WiFi, dnsServer, IPAddress(192,168,4,1), IPAddress(255,255,255,0))) {
            Serial.println("AP or captive DNS failed");
        } else {
            Serial.println("AP mode: ESP32-AP @ 192.168.4.1, mDNS: esp32.local");
        }
    }
    MDNS.begin("esp32");
    server.on("/", HTTP_GET, handleRoot);
    server.on("/pwm", HTTP_GET, handlePWM);
    server.onNotFound([]() {
        IPAddress ip = inAPmode ? WiFi.softAPIP() : WiFi.localIP();
        server.sendHeader("Location", String("http://") + ip.toString(), true);
        server.send(302, "text/plain", "");
    });
    server.begin();
}
