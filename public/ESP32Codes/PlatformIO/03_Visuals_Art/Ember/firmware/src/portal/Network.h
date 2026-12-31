#include <FieldTrace.h>
#pragma once

static bool mdnsHostnameTaken(const char* name) {
    IPAddress addr = MDNS.queryHost(name, 2000);
    if (!addr) return false;
    if (WiFi.status() == WL_CONNECTED) return addr != WiFi.localIP();
    return addr != WiFi.softAPIP();
}

static void setupMDNS() {
    delay(300);

    if (!g_apMode && strcmp(settings.hostname, "ember") == 0 && mdnsHostnameTaken("ember")) {
        uint8_t mac4 = 0, mac5 = 0;
        getDeviceMacSuffix(mac4, mac5);
        snprintf(settings.hostname, sizeof(settings.hostname), "ember-%02x%02x", mac4, mac5);
        C3_TRACE(Serial.printf("mDNS: ember.local taken, using %s.local\n", settings.hostname));
        saveSettings();
    }

    if (!g_apMode && WiFi.status() == WL_CONNECTED) {
        WiFi.setHostname(settings.hostname);
    }

    if (MDNS.begin(settings.hostname)) {
        MDNS.addService("http", "tcp", 80);
        C3_TRACE(Serial.printf("mDNS: %s.local\n", settings.hostname));
    } else {
        C3_TRACE(Serial.printf("mDNS: failed to start for %s\n", settings.hostname));
    }

    ArduinoOTA.setHostname(settings.hostname);
    ArduinoOTA.setPort(3232);
    ArduinoOTA.onStart([]() {
        g_otaUploadSeen = true;
        g_otaUploadFinished = false;
        beginOtaDrain();
    });
    ArduinoOTA.onProgress([](unsigned int, unsigned int) {
        g_otaLastActivityMs = millis();
    });
    ArduinoOTA.onEnd([]() {
        g_otaUploadFinished = true;
        g_otaUploadSeen = false;
        g_otaInProgress = false;
    });
    ArduinoOTA.onError([](ota_error_t) {
        g_otaUploadFinished = false;
        g_otaUploadSeen = false;
        g_otaInProgress = false;
    });
    ArduinoOTA.begin();
}

// Channel 0 is rejected by esp_wifi_set_config on this core, so use the
// driver's own soft-AP default (6) instead of the old forced channel 1.
static bool startSoftApOnce(const char* ssid) {
    const IPAddress ip(192, 168, 4, 1);
    WiFi.persistent(false);
    WiFi.mode(WIFI_OFF);
    delay(100);
    WiFi.mode(WIFI_AP);
    delay(100);
    WiFi.setSleep(false);
    esp_wifi_set_ps(WIFI_PS_NONE);
    WiFi.setTxPower(WIFI_POWER_19_5dBm);
    WiFi.softAPConfig(ip, ip, IPAddress(255, 255, 255, 0));
    return WiFi.softAP(ssid, "ember123", 6, 0, 4);
}

// Captive-portal async DNS responder accepting EDNS0 (ARCount >= 0) queries immediately inside lwIP RX context.
static void handleCaptiveDnsPacket(AsyncUDPPacket& packet) {
    const uint8_t* pkt = packet.data();
    size_t r = packet.length();
    if (!pkt || r < 12 || r > 512) return;

    uint16_t flags   = ((uint16_t)pkt[2] << 8) | pkt[3];
    uint16_t qdCount = ((uint16_t)pkt[4] << 8) | pkt[5];
    // Only handle standard queries (QR=0, OPCODE=0) with at least one question; allow ARCount >= 0 (EDNS0 OPT).
    if ((flags & 0xF800) != 0 || qdCount == 0) return;

    size_t pos = 12;
    bool terminated = false;
    while (pos < r) {
        uint8_t labLen = pkt[pos++];
        if (labLen == 0) {
            terminated = true;
            break;
        }
        if ((labLen & 0xC0) != 0 || pos + labLen > r) return;
        pos += labLen;
    }
    if (!terminated || pos + 4 > r) return;

    size_t qEnd = pos + 4;
    if (qEnd > 512 - 16) return;

    uint16_t qType  = ((uint16_t)pkt[pos] << 8) | pkt[pos + 1];
    uint16_t qClass = ((uint16_t)pkt[pos + 2] << 8) | pkt[pos + 3];

    uint8_t resp[512];
    memcpy(resp, pkt, qEnd);
    uint16_t rFlags = 0x8400 | (flags & 0x0100); // QR=1, AA=1, copy RD, RCODE=0
    resp[2]  = (uint8_t)(rFlags >> 8);
    resp[3]  = (uint8_t)(rFlags & 0xFF);
    resp[4]  = 0; resp[5]  = 1; // QDCOUNT = 1
    resp[8]  = 0; resp[9]  = 0; // NSCOUNT = 0
    resp[10] = 0; resp[11] = 0; // ARCOUNT = 0

    size_t respLen = qEnd;
    if ((qClass == 1 || qClass == 255) && (qType == 1 || qType == 255)) {
        resp[6] = 0; resp[7] = 1; // ANCOUNT = 1
        uint8_t ans[16] = {
            0xC0, 0x0C,             // Name pointer to Question (offset 12)
            0x00, 0x01,             // TYPE = A
            0x00, 0x01,             // CLASS = IN
            0x00, 0x00, 0x00, 0x3C, // TTL = 60s
            0x00, 0x04,             // RDLENGTH = 4
            g_apIp[0], g_apIp[1], g_apIp[2], g_apIp[3]
        };
        memcpy(resp + qEnd, ans, sizeof(ans));
        respLen = qEnd + sizeof(ans);
    } else {
        // Answer AAAA/HTTPS/SVCB with clean NOERROR NODATA so clients immediately fall back to IPv4 A.
        resp[6] = 0; resp[7] = 0;
    }

    packet.write(resp, respLen);
}

static bool bringUpAp(const char* ssid) {
    bool apOk = startSoftApOnce(ssid);
    if (!apOk) {
        C3_TRACE(Serial.println("AP start failed, retrying"));
        apOk = startSoftApOnce(ssid);
    }
    g_apIp = WiFi.softAPIP();
    g_dnsUdp.close();
    g_dnsStarted = settings.captive && g_dnsUdp.listen(53);
    if (g_dnsStarted) {
        g_dnsUdp.onPacket(handleCaptiveDnsPacket);
    }
    C3_TRACE(Serial.printf("AP up ssid=%s IP=%s ok=%d dns=%d ch=%d\n",
                  ssid,
                  g_apIp.toString().c_str(),
                  (int)apOk,
                  (int)g_dnsStarted,
                  WiFi.channel()));
    return apOk;
}

static shared_wifi::StaMonitor g_staMonitor;

static void serviceWiFiReconnect(unsigned long now) {
#ifdef EMBER_AUDIO
    (void)now;
    return;
#else
    g_staMonitor.service(now, settings.wifiSSID, settings.hostname, settings.wifiEnabled, g_apMode);
#endif
}

static void setupWiFi() {
    g_apMode = false;
    uint8_t mac4 = 0, mac5 = 0;
    getDeviceMacSuffix(mac4, mac5);

#ifdef EMBER_AUDIO
    bool credsDirty = false;
    if (settings.apSSID[0] == '\0') {
        snprintf(settings.apSSID, sizeof(settings.apSSID), "Ember-Audio-%02X%02X", mac4, mac5);
        credsDirty = true;
    }
    if (settings.hostname[0] == '\0') {
        snprintf(settings.hostname, sizeof(settings.hostname), "ember-audio-%02x%02x", mac4, mac5);
        credsDirty = true;
    }
    if (settings.wifiSSID[0] != '\0' || settings.wifiPass[0] != '\0') {
        settings.wifiSSID[0] = '\0';
        settings.wifiPass[0] = '\0';
        credsDirty = true;
    }
    if (credsDirty) saveSettings();
    g_apMode = true;
    bringUpAp(settings.apSSID);
    return;
#else
    if (strlen(settings.apSSID) == 0) {
        snprintf(settings.apSSID, sizeof(settings.apSSID), "Ember-%02X%02X", mac4, mac5);
        saveSettings();
    }

    shared_wifi::StaConfig staCfg;
    staCfg.ssid = settings.wifiSSID;
    staCfg.pass = settings.wifiPass;
    staCfg.hostname = settings.hostname;
    if (g_staMonitor.connect(staCfg)) {
        return;
    }
    g_apMode = true;
    bringUpAp(settings.apSSID);
#endif
}
