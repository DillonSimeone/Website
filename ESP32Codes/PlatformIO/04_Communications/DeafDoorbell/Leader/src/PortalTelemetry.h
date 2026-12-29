#pragma once
#include "PortalHttp.h"

inline int appendPairedFollowersJson(char *buf, size_t bufSize, int offset, unsigned long now) {
    for (int i = 0; i < pairedFollowerCount; i++) {
        if (offset < 0 || (size_t)offset >= bufSize) return offset;
        char macStr[18];
        snprintf(macStr, sizeof(macStr), "%02X:%02X:%02X:%02X:%02X:%02X",
                 pairedFollowers[i].mac[0], pairedFollowers[i].mac[1], pairedFollowers[i].mac[2],
                 pairedFollowers[i].mac[3], pairedFollowers[i].mac[4], pairedFollowers[i].mac[5]);
        bool heard = pairedFollowers[i].lastSeenMs != 0;
        uint32_t ageSec = heard ? (uint32_t)((now - pairedFollowers[i].lastSeenMs) / 1000UL)
                                : (uint32_t)(now / 1000UL);
        bool missing = ageSec >= (FOLLOWER_MISSING_MS / 1000UL);
        size_t remain = bufSize - (size_t)offset;
        int wrote = snprintf(buf + offset, remain,
            "%s{\"mac\":\"%s\",\"ageSec\":%u,\"area\":%u,\"heard\":%s,\"missing\":%s,\"idMismatch\":%s}",
            (i > 0) ? "," : "",
            macStr,
            ageSec,
            pairedFollowers[i].triggerArea,
            heard ? "true" : "false",
            missing ? "true" : "false",
            pairedFollowers[i].idMismatch ? "true" : "false");
        if (wrote < 0 || (size_t)wrote >= remain) return offset;
        offset += wrote;
    }
    return offset;
}

inline void handleData() {
    char colorHex[8];
    colorToHexBuf(colorHex, sizeof(colorHex), colorR, colorG, colorB);

    float reportedMad = max(currentMAD, peakMADSincePoll);
    peakMADSincePoll = currentMAD;

    unsigned long now = millis();
    bool activePair = isPairingActive(now);
    uint32_t pairSec = pairingSecondsLeft(now);
    uint32_t cooldownRemMs = leaderAlertRemainingMs(now);

    static char jsonBuf[2560];
    int offset = snprintf(jsonBuf, sizeof(jsonBuf),
        "{\"mad\":%.1f,\"level\":%.1f,\"threshold\":%d,\"debounce\":%u,\"cooldownMs\":%u,\"duration\":%d,\"brightness\":%d,\"party\":%s,\"color\":\"%s\",\"pattern\":%d,\"speed\":%.1f,\"netId\":\"%04X\",\"leaderId\":%d,\"pairing\":%s,\"pairSec\":%u,\"pairedCount\":%d,\"triggered\":%s,\"diagTotal\":%u,\"micFault\":%s,\"nvsFault\":%s,\"wifiConnected\":false,\"rssi\":0,\"ip\":\"192.168.4.1\",\"ssid\":\"%s\",\"espTotal\":%u,\"espValid\":%u,\"espUnknown\":%u,\"followers\":[",
        reportedMad,
        levelLP,
        threshold,
        debounceChunks,
        cooldownRemMs,
        duration,
        brightness,
        partyMode ? "true" : "false",
        colorHex,
        patternId,
        (float)speedX10 / 10.0f,
        networkId,
        leaderId,
        activePair ? "true" : "false",
        pairSec,
        pairedFollowerCount,
        uiTriggered ? "true" : "false",
        totalDiagEvents,
        micFault ? "true" : "false",
        nvsFault ? "true" : "false",
        apSsid.c_str(),
        totalEspNowPackets,
        validDoorbellPackets,
        unknownPackets
    );

    if (offset > 0 && (size_t)offset < sizeof(jsonBuf)) {
        offset = appendPairedFollowersJson(jsonBuf, sizeof(jsonBuf), offset, now);
    }
    if (offset > 0 && (size_t)offset < sizeof(jsonBuf)) {
        snprintf(jsonBuf + offset, sizeof(jsonBuf) - (size_t)offset, "]}");
    }
    server.send(200, "application/json", jsonBuf);
    uiTriggered = false;
}

// 24-Hour continuous audio history streaming (batched into 1KB chunks to avoid 1440 TCP stalls)
inline void handleHistory() {
    server.setContentLength(CONTENT_LENGTH_UNKNOWN);
    server.send(200, "application/json", "{\"points\":[");

    int startIdx = (historyHead - historyCount + HISTORY_24H_POINTS) % HISTORY_24H_POINTS;
    char batchBuf[1024];
    int offset = 0;

    for (int i = 0; i < historyCount; i++) {
        int idx = (startIdx + i) % HISTORY_24H_POINTS;
        int minsAgo = historyCount - 1 - i;
        offset += snprintf(batchBuf + offset, sizeof(batchBuf) - offset, "%s[%d,%u,%u]",
                           (i > 0) ? "," : "",
                           minsAgo,
                           history24h[idx].peakMad,
                           history24h[idx].triggers);
        if (offset > 920) {
            server.sendContent(batchBuf);
            serviceAudioDuringHttp();
            offset = 0;
        }
    }
    snprintf(batchBuf + offset, sizeof(batchBuf) - offset, "]}");
    server.sendContent(batchBuf);
    serviceAudioDuringHttp();
}

// Trigger history log streaming (batched)
inline void handleTriggers() {
    server.setContentLength(CONTENT_LENGTH_UNKNOWN);
    server.send(200, "application/json", "");

    char batchBuf[1024];
    int offset = snprintf(batchBuf, sizeof(batchBuf), "{\"total\":%u,\"triggers\":[", totalTriggerCount);

    for (int i = 0; i < triggerLogCount; i++) {
        int idx = (triggerLogHead - 1 - i + MAX_TRIGGER_LOGS) % MAX_TRIGGER_LOGS;
        TriggerLogEntry &t = triggerLog[idx];

        uint32_t ageSec = (millis() - t.timestampMs) / 1000UL;
        char hexCol[8];
        colorToHexBuf(hexCol, sizeof(hexCol), t.r, t.g, t.b);

        offset += snprintf(batchBuf + offset, sizeof(batchBuf) - offset,
                           "%s{\"ageSec\":%u,\"mad\":%u,\"thresh\":%u,\"color\":\"%s\",\"isTest\":%s}",
                           (i > 0) ? "," : "",
                           ageSec,
                           t.peakMad,
                           t.threshold,
                           hexCol,
                           t.isTest ? "true" : "false");
        if (offset > 860) {
            server.sendContent(batchBuf);
            serviceAudioDuringHttp();
            offset = 0;
        }
    }

    snprintf(batchBuf + offset, sizeof(batchBuf) - offset, "]}");
    server.sendContent(batchBuf);
    serviceAudioDuringHttp();
}

inline void handleClearTriggers() {
    triggerLogHead = 0;
    triggerLogCount = 0;
    totalTriggerCount = 0;
    server.send(200, "text/plain", "OK");
}

// ESP-NOW traffic inspector log streaming (batched)
inline void handleEspNowLog() {
    server.setContentLength(CONTENT_LENGTH_UNKNOWN);
    server.send(200, "application/json", "");

    char batchBuf[1024];
    int offset = snprintf(batchBuf, sizeof(batchBuf),
                          "{\"total\":%u,\"doorbell\":%u,\"unknown\":%u,\"logs\":[",
                          totalEspNowPackets, validDoorbellPackets, unknownPackets);

    for (int i = 0; i < espNowLogCount; i++) {
        int idx = (espNowLogHead - 1 - i + MAX_ESPNOW_LOGS) % MAX_ESPNOW_LOGS;
        EspNowLogEntry &e = espNowLog[idx];

        char macStr[18];
        snprintf(macStr, sizeof(macStr), "%02X:%02X:%02X:%02X:%02X:%02X",
                 e.mac[0], e.mac[1], e.mac[2], e.mac[3], e.mac[4], e.mac[5]);

        char hexPayload[34] = {0};
        int pLen = min((int)e.len, 16);
        for (int p = 0; p < pLen; p++) {
            snprintf(hexPayload + (p * 2), 3, "%02X", e.payload[p]);
        }

        uint32_t ageSec = (millis() - e.timestampMs) / 1000UL;

        offset += snprintf(batchBuf + offset, sizeof(batchBuf) - offset,
                           "%s{\"mac\":\"%s\",\"len\":%d,\"payload\":\"%s\",\"timeAgoSec\":%u,\"isDoorbell\":%s}",
                           (i > 0) ? "," : "",
                           macStr,
                           e.len,
                           hexPayload,
                           ageSec,
                           e.isDoorbell ? "true" : "false");
        if (offset > 800) {
            server.sendContent(batchBuf);
            serviceAudioDuringHttp();
            offset = 0;
        }
    }

    snprintf(batchBuf + offset, sizeof(batchBuf) - offset, "]}");
    server.sendContent(batchBuf);
    serviceAudioDuringHttp();
}

inline void handleClearEspNowLog() {
    espNowLogHead = 0;
    espNowLogCount = 0;
    totalEspNowPackets = 0;
    validDoorbellPackets = 0;
    unknownPackets = 0;
    server.send(200, "text/plain", "OK");
}

// Acoustic Diagnostic Flight Recorder JSON endpoint (batched)
inline void handleDiagnostics() {
    server.setContentLength(CONTENT_LENGTH_UNKNOWN);
    server.send(200, "application/json", "");

    char batchBuf[1024];
    int offset = snprintf(batchBuf, sizeof(batchBuf),
                          "{\"total\":%u,\"debounce\":%u,\"events\":[",
                          totalDiagEvents, debounceChunks);

    for (int i = 0; i < diagLogCount; i++) {
        int idx = (diagLogHead - 1 - i + MAX_DIAG_LOGS) % MAX_DIAG_LOGS;
        DiagEventEntry &e = diagLog[idx];
        uint32_t ageSec = (millis() - e.timestampMs) / 1000UL;

        char traceStr[128] = {0};
        int tOff = 0;
        for (int c = 0; c < e.traceCount; c++) {
            tOff += snprintf(traceStr + tOff, sizeof(traceStr) - tOff, "%s%u", (c > 0) ? "," : "", e.trace[c]);
        }

        offset += snprintf(batchBuf + offset, sizeof(batchBuf) - offset,
                           "%s{\"ageSec\":%u,\"ms\":%u,\"type\":\"%s\",\"peak\":%u,\"thresh\":%u,\"above\":%u,\"req\":%u,\"durMs\":%u,\"coolMs\":%u,\"configuredMs\":%d,\"rejectedMs\":%lld,\"trace\":[%s]}",
                           (i > 0) ? "," : "",
                           ageSec,
                           e.timestampMs,
                           diagTypeToStr(e.eventType),
                           e.peakMad,
                           e.threshold,
                           e.chunksAbove,
                           e.requiredChunks,
                           e.durationMs,
                           e.cooldownRemMs,
                           e.configuredMs,
                           (long long)e.rejectedMs,
                           traceStr);
        if (offset > 640) {
            server.sendContent(batchBuf);
            serviceAudioDuringHttp();
            offset = 0;
        }
    }

    snprintf(batchBuf + offset, sizeof(batchBuf) - offset, "]}");
    server.sendContent(batchBuf);
    serviceAudioDuringHttp();
}

// Downloadable CSV export of Acoustic Flight Recorder + Trigger History
inline void handleDiagnosticsCsv() {
    server.sendHeader("Content-Disposition", "attachment; filename=\"deafdoorbell_diagnostics.csv\"");
    server.setContentLength(CONTENT_LENGTH_UNKNOWN);
    server.send(200, "text/csv", "");

    char batchBuf[1024];
    int offset = snprintf(batchBuf, sizeof(batchBuf),
        "Event_Index,Age_Sec,Uptime_Ms,Decision,Peak_MAD,Threshold_MAD,Chunks_Above,Required_Chunks,Duration_Ms,Cooldown_Rem_Ms,Chunk_Trace_3.2ms,Configured_Duration_Ms,Rejected_Value_Ms\r\n");

    for (int i = 0; i < diagLogCount; i++) {
        int idx = (diagLogHead - 1 - i + MAX_DIAG_LOGS) % MAX_DIAG_LOGS;
        DiagEventEntry &e = diagLog[idx];
        uint32_t ageSec = (millis() - e.timestampMs) / 1000UL;

        char traceStr[128] = {0};
        int tOff = 0;
        for (int c = 0; c < e.traceCount; c++) {
            tOff += snprintf(traceStr + tOff, sizeof(traceStr) - tOff, "%s%u", (c > 0) ? " -> " : "", e.trace[c]);
        }

        offset += snprintf(batchBuf + offset, sizeof(batchBuf) - offset,
                           "%d,%u,%u,%s,%u,%u,%u,%u,%u,%u,\"%s\",%d,%lld\r\n",
                           i + 1,
                           ageSec,
                           e.timestampMs,
                           diagTypeToStr(e.eventType),
                           e.peakMad,
                           e.threshold,
                           e.chunksAbove,
                           e.requiredChunks,
                           e.durationMs,
                           e.cooldownRemMs,
                           traceStr,
                           e.configuredMs,
                           (long long)e.rejectedMs);
        if (offset > 640) {
            server.sendContent(batchBuf);
            serviceAudioDuringHttp();
            offset = 0;
        }
    }
    if (offset > 0) {
        server.sendContent(batchBuf);
        serviceAudioDuringHttp();
    }
}

inline void handleClearDiagnostics() {
    diagLogHead = 0;
    diagLogCount = 0;
    totalDiagEvents = 0;
    server.send(200, "text/plain", "OK");
}
