#pragma once
#include "PortalTelemetry.h"

inline void handleSet() {
    if (server.hasArg("duration")) {
        int requestedMs = parseDurationMs(server.arg("duration").c_str());
        if (!requestedMs) {
            server.send(400, "text/plain", "Duration must be an integer from 1000 to 10000 ms.");
            return;
        }
        duration = requestedMs;
    }
    if (server.hasArg("threshold")) threshold = clampThreshold(server.arg("threshold").toInt());
    if (server.hasArg("bright"))    brightness = server.arg("bright").toInt();
    if (server.hasArg("party"))     partyMode  = server.arg("party") == "1";
    if (server.hasArg("color"))     parseHexColor(server.arg("color"));
    if (server.hasArg("pattern"))   patternId      = (uint8_t)server.arg("pattern").toInt();
    if (server.hasArg("speed"))     speedX10       = (uint8_t)constrain((int)(server.arg("speed").toFloat() * 10), 4, 30);
    if (server.hasArg("debounce"))  debounceChunks = (uint8_t)constrain(server.arg("debounce").toInt(), 1, 8);
    if (server.hasArg("leaderId"))  leaderId       = (uint8_t)constrain(server.arg("leaderId").toInt(), 1, 8);
    if (server.hasArg("netId")) {
        String nStr = server.arg("netId");
        if (nStr.startsWith("0x") || nStr.startsWith("0X")) nStr = nStr.substring(2);
        uint16_t parsedNet = (uint16_t)strtoul(nStr.c_str(), NULL, 16);
        if (parsedNet != 0) networkId = parsedNet;
    }

    bool wifiChanged = false;
    if (server.hasArg("ap_ssid")) {
        String s = server.arg("ap_ssid");
        s.trim();
        if (s.length() > 0 && s.length() <= 32) {
            apSsid = s;
            wifiChanged = true;
        }
    }
    if (server.hasArg("ap_pass")) {
        String p = server.arg("ap_pass");
        p.trim();
        if (p.length() >= 8 && p.length() <= 64) {
            apPass = p;
            wifiChanged = true;
        }
    }

    if (wifiChanged) {
        saveSettings();
        wifiRestartPending = true;
        wifiRestartAtMs = millis() + 600;
        DEBUG_PRINTF("Wi-Fi credentials updated: SSID='%s', rebooting...\n", apSsid.c_str());
    } else {
        markSettingsDirty();
    }
    server.send(200, "text/plain", "OK");
}

inline void handlePair() {
    if (server.hasArg("enable")) {
        bool en = server.arg("enable") == "1";
        pairingModeActive = en;
        if (en) pairingStartMs = millis();
    }

    unsigned long now = millis();
    bool active = isPairingActive(now);
    uint32_t secLeft = pairingSecondsLeft(now);

    static char jsonBuf[2560];
    int offset = snprintf(jsonBuf, sizeof(jsonBuf),
        "{\"active\":%s,\"secLeft\":%u,\"netId\":\"%04X\",\"count\":%d,\"followers\":[",
        active ? "true" : "false", secLeft, networkId, pairedFollowerCount);

    if (offset > 0 && (size_t)offset < sizeof(jsonBuf)) {
        offset = appendPairedFollowersJson(jsonBuf, sizeof(jsonBuf), offset, now);
    }
    if (offset > 0 && (size_t)offset < sizeof(jsonBuf)) {
        snprintf(jsonBuf + offset, sizeof(jsonBuf) - (size_t)offset, "]}");
    }
    server.send(200, "application/json", jsonBuf);
}

inline void handleSetFollowerArea() {
    if (!server.hasArg("mac") || !server.hasArg("area")) {
        server.send(400, "text/plain", "Missing mac or area");
        return;
    }
    String macStr = server.arg("mac");
    uint8_t newArea = (uint8_t)server.arg("area").toInt();

    uint8_t targetMac[6] = {0};
    int parsed = sscanf(macStr.c_str(), "%hhx:%hhx:%hhx:%hhx:%hhx:%hhx",
                        &targetMac[0], &targetMac[1], &targetMac[2],
                        &targetMac[3], &targetMac[4], &targetMac[5]);
    if (parsed != 6) {
        server.send(400, "text/plain", "Invalid MAC format");
        return;
    }

    bool found = false;
    for (int i = 0; i < pairedFollowerCount; i++) {
        if (memcmp(pairedFollowers[i].mac, targetMac, 6) == 0) {
            pairedFollowers[i].triggerArea = newArea;
            found = true;
            break;
        }
    }
    if (!found && pairedFollowerCount < MAX_PAIRED_FOLLOWERS) {
        memcpy(pairedFollowers[pairedFollowerCount].mac, targetMac, 6);
        pairedFollowers[pairedFollowerCount].lastSeenMs = 0;
        pairedFollowers[pairedFollowerCount].firmwareVer = PROTOCOL_VERSION;
        pairedFollowers[pairedFollowerCount].idMismatch = false;
        pairedFollowers[pairedFollowerCount].triggerArea = newArea;
        pairedFollowerCount++;
    }

    savePairedFollowers();
    addOrUpdateFollowerPeer(targetMac);

    PairOfferPacket offer;
    offer.magic = DEAF_DOORBELL_MAGIC;
    offer.msgType = MSG_PAIR_OFFER;
    memcpy(offer.targetMac, targetMac, 6);
    offer.networkId = networkId;
    offer.leaderId = leaderId;
    offer.triggerArea = newArea;

    sendEspNow(ESPNOW_BROADCAST_MAC, (uint8_t*)&offer, sizeof(offer));

    server.send(200, "text/plain", "OK");
}

inline void handleTest() {
    triggerAlert(true);
    server.send(200, "text/plain", "TEST_SENT");
}
