#pragma once
#include "Recovery.h"
#include <esp_wifi.h>
#include "Config.h"
#include "TelemetryLog.h"

// ===== ALERT EXECUTION & BURST STATE =====
inline bool leaderAlertActive = false;
inline AlertTiming alertTiming;
inline int burstPacketsRemaining = 0;
inline unsigned long nextBurstPacketMs = 0;
inline DoorbellPacket activeAlertPacket;
inline bool uiTriggered = false;
inline float lastTriggerMAD = 0.0f;
inline bool nvsSaveFollowersPending = false;
inline esp_err_t sendEspNow(const uint8_t *mac, const uint8_t *data, size_t len);

#ifdef LEGACY_FOLLOWER_SUPPORT
inline LegacyDoorbellMsg activeLegacyMsg;
inline unsigned long legacyAlertStartMs = 0;
inline unsigned long nextLegacyPartyShiftMs = 0;
inline uint16_t legacyPartyHue = 0;
#endif

inline void addOrUpdateFollowerPeer(const uint8_t *mac) {
    if (!mac) return;
    esp_now_peer_info_t peerInfo = {};
    memcpy(peerInfo.peer_addr, mac, 6);
    peerInfo.channel = 1;
    peerInfo.ifidx = WIFI_IF_AP;
    peerInfo.encrypt = false;

    if (esp_now_is_peer_exist(mac)) {
        esp_now_mod_peer(&peerInfo);
    } else {
        esp_now_add_peer(&peerInfo);
    }
}

inline void recordFollowerInMemory(const uint8_t *mac, uint8_t ver = PROTOCOL_VERSION) {
    if (!mac) return;
    for (int i = 0; i < pairedFollowerCount; i++) {
        if (memcmp(pairedFollowers[i].mac, mac, 6) == 0) {
            pairedFollowers[i].lastSeenMs = millis();
            pairedFollowers[i].firmwareVer = ver;
            pairedFollowers[i].idMismatch = false;
            nvsSaveFollowersPending = true;
            return;
        }
    }
    if (pairedFollowerCount < MAX_PAIRED_FOLLOWERS) {
        memcpy(pairedFollowers[pairedFollowerCount].mac, mac, 6);
        pairedFollowers[pairedFollowerCount].lastSeenMs = millis();
        pairedFollowers[pairedFollowerCount].firmwareVer = ver;
        pairedFollowers[pairedFollowerCount].idMismatch = false;
        pairedFollowers[pairedFollowerCount].triggerArea = 0;
        pairedFollowerCount++;
        nvsSaveFollowersPending = true;
    }
}

// ============================================================
//  ESP-NOW Receive Callback (Fast & Non-Blocking)
// ============================================================
// Only the loop mutates follower records, logs and pairing state.
struct ReceivedFrame {
    uint8_t mac[6];
    uint8_t payload[16];
    uint8_t len;
};
static_assert(sizeof(HeartbeatPacket) <= 16 && sizeof(PairBeaconPacket) <= 16);
inline StaticQueue_t receiveQueueState;
inline uint8_t receiveStorage[16 * sizeof(ReceivedFrame)];
inline QueueHandle_t receiveQueue = nullptr;

inline void onMasterEspNowRecv(const uint8_t *mac, const uint8_t *data, int len) {
    if (!mac || !data || len <= 0) {
        return;
    }
    ReceivedFrame frame = {};
    memcpy(frame.mac, mac, 6);
    memcpy(frame.payload, data, min(len, 16));
    frame.len = min(len, 255);
    xQueueSend(receiveQueue, &frame, 0);
}

inline void processReceivedFrame(const uint8_t *mac, const uint8_t *data, int len) {
    if (len >= (int)sizeof(HeartbeatPacket) && data != NULL && mac != NULL
        && data[0] == DEAF_DOORBELL_MAGIC && data[1] == MSG_HEARTBEAT) {
        const HeartbeatPacket *hb = (const HeartbeatPacket *)data;
        for (int i = 0; i < pairedFollowerCount; i++) {
            if (memcmp(pairedFollowers[i].mac, mac, 6) == 0) {
                pairedFollowers[i].lastSeenMs = millis();
                pairedFollowers[i].firmwareVer = hb->firmwareVer;
                pairedFollowers[i].idMismatch = (hb->networkId != networkId);
                break;
            }
        }
        return;
    }

    totalEspNowPackets++;

    EspNowLogEntry entry;
    if (mac) memcpy(entry.mac, mac, 6);
    else memset(entry.mac, 0, 6);

    entry.len = (uint8_t)min(len, 255);
    memset(entry.payload, 0, 16);
    if (data && len > 0) memcpy(entry.payload, data, min(len, 16));
    entry.timestampMs = millis();
    entry.isDoorbell = false;

    if (len >= 2 && data != NULL && data[0] == DEAF_DOORBELL_MAGIC) {
        uint8_t msgType = data[1];

        if (msgType == MSG_ALERT) {
            entry.isDoorbell = true;
            validDoorbellPackets++;
        }
        else if (msgType == MSG_PAIR_BEACON) {
            if (isPairingActive(millis()) && mac) {
                uint8_t assignedArea = 0;
                for (int i = 0; i < pairedFollowerCount; i++) {
                    if (memcmp(pairedFollowers[i].mac, mac, 6) == 0) {
                        assignedArea = pairedFollowers[i].triggerArea;
                        break;
                    }
                }

                PairOfferPacket offer;
                offer.magic = DEAF_DOORBELL_MAGIC;
                offer.msgType = MSG_PAIR_OFFER;
                memcpy(offer.targetMac, mac, 6);
                offer.networkId = networkId;
                offer.leaderId = leaderId;
                offer.triggerArea = assignedArea;
                addOrUpdateFollowerPeer(offer.targetMac);
                sendEspNow(ESPNOW_BROADCAST_MAC, (uint8_t *)&offer, sizeof(offer));
            }
        }
        else if (msgType == MSG_PAIR_CONFIRM) {
            uint8_t ver = (len >= (int)sizeof(PairBeaconPacket)) ? ((const PairBeaconPacket*)data)->firmwareVer : PROTOCOL_VERSION;
            recordFollowerInMemory(mac, ver);
        }
    }
    else if (len >= (int)sizeof(LegacyDoorbellMsg) && data != NULL && data[0] == 0x01) {
        entry.isDoorbell = true;
        validDoorbellPackets++;
    }
    else {
        unknownPackets++;
    }

    espNowLog[espNowLogHead] = entry;
    espNowLogHead = (espNowLogHead + 1) % MAX_ESPNOW_LOGS;
    if (espNowLogCount < MAX_ESPNOW_LOGS) espNowLogCount++;
}

inline bool tryInitEspNow() {
    if (!startRadio(WIFI_IF_AP, onMasterEspNowRecv)) {
        return false;
    }
    for (int i = 0; i < pairedFollowerCount; i++) {
        addOrUpdateFollowerPeer(pairedFollowers[i].mac);
    }
    return true;
}

inline void setupESPNow() {
    receiveQueue = xQueueCreateStatic(16, sizeof(ReceivedFrame), receiveStorage, &receiveQueueState);
    tryInitEspNow();
}

inline uint32_t leaderAlertRemainingMs(unsigned long now) {
    if (!leaderAlertActive) {
        return 0;
    }
    if (!alertTiming.valid()) {
        recordDiagEvent(DIAG_COOLDOWN_RESET, 0, 0, 0, 0, 0, nullptr, 0, alertTiming.intervalMs);
        leaderAlertActive = false;
        burstPacketsRemaining = 0;
#ifdef LEGACY_FOLLOWER_SUPPORT
        nextLegacyPartyShiftMs = 0;
#endif
        return 0;
    }
    uint32_t remainingMs = alertTiming.remaining(now);
    leaderAlertActive = remainingMs != 0;
    return remainingMs;
}

inline bool isLeaderAlertActive(unsigned long now) {
    return leaderAlertRemainingMs(now) != 0;
}

inline esp_err_t sendEspNow(const uint8_t *mac, const uint8_t *data, size_t len) {
    if (!espNowReady || mac == NULL || data == NULL || len == 0) {
        return ESP_ERR_ESPNOW_NOT_INIT;
    }
    // A full TX queue drops this copy. It does not mean the radio is dead.
    return sendRadioPacket(mac, data, len);
}

inline void serviceEspNowLink(unsigned long now) {
    if (espNowReady) return;
    if (lastEspNowAttemptMs != 0 && (now - lastEspNowAttemptMs) < 3000UL) return;
    lastEspNowAttemptMs = now;
    tryInitEspNow();
}

// ============================================================
//  Zero-Stall Broadcast Alert Engine
//  - In standard mode: sends 19-byte v3 DoorbellPacket (0xDB magic)
//  - In leader-legacy mode: beams 6-byte LegacyDoorbellMsg (0x01)
//    on open broadcast first, plus v3 DoorbellPacket for dual support
// ============================================================
inline void sendAlertPacketNow() {
#ifdef LEGACY_FOLLOWER_SUPPORT
    sendEspNow(ESPNOW_BROADCAST_MAC, (uint8_t*)&activeLegacyMsg, sizeof(activeLegacyMsg));
#endif
    sendEspNow(ESPNOW_BROADCAST_MAC, (uint8_t*)&activeAlertPacket, sizeof(activeAlertPacket));
}

inline void triggerAlert(bool isTest = false) {
    alertSeqCounter++;
    activeAlertPacket.magic      = DEAF_DOORBELL_MAGIC;
    activeAlertPacket.msgType    = MSG_ALERT;
    activeAlertPacket.networkId  = networkId;
    activeAlertPacket.seqId      = alertSeqCounter;
    activeAlertPacket.leaderId   = leaderId;
    activeAlertPacket.ttl        = 2; // Allow up to 2 repeater hops
    activeAlertPacket.patternId  = patternId;
    activeAlertPacket.durationMs = safeDurationMs(duration);
    activeAlertPacket.brightness = (uint8_t)constrain(brightness, 10, 100);
    activeAlertPacket.speedX10   = speedX10;
    activeAlertPacket.partyMode  = partyMode ? 1 : 0;

    uint8_t r = 0, g = 0, b = 0;
    if (partyMode) {
        getRandomPartyColor(r, g, b);
    } else {
        r = colorR;
        g = colorG;
        b = colorB;
    }

    // v3 Followers apply brightness via FastLED.setBrightness()
    activeAlertPacket.r = r;
    activeAlertPacket.g = g;
    activeAlertPacket.b = b;

    unsigned long now = millis();

#ifdef LEGACY_FOLLOWER_SUPPORT
    // Old Followers use fixed LED_BRIGHTNESS=255 and expect brightness pre-scaled into RGB
    float bScale = constrain(brightness, 10, 100) / 100.0f;
    activeLegacyMsg.msgType    = 0x01;
    activeLegacyMsg.durationMs = activeAlertPacket.durationMs;
    activeLegacyMsg.r          = (uint8_t)(r * bScale);
    activeLegacyMsg.g          = (uint8_t)(g * bScale);
    activeLegacyMsg.b          = (uint8_t)(b * bScale);

    // If Party Mode is enabled, step legacy Follower hues every 1025ms (just past their 1000ms cooldown)
    legacyAlertStartMs = now;
    legacyPartyHue   = (uint16_t)random(0, 360);
    nextLegacyPartyShiftMs = partyMode ? (now + 1025) : 0;
#endif

    // Immediately fire burst packet 1 BEFORE logging or serial print (0 latency!)
    sendAlertPacketNow();

    // Schedule 3 follow-up broadcast packets spaced 12ms apart
    burstPacketsRemaining = 3;
    nextBurstPacketMs = now + 12;
    // Cooldown stays equal to the visual duration so a second ring does not restart the animation.
    alertTiming.begin(now, activeAlertPacket.durationMs);
    leaderAlertActive = true;
    uiTriggered = true;

    // Record to trigger history log after Packet 1 is already on the air
    recordTrigger(isTest ? 0.0f : lastTriggerMAD, activeAlertPacket.r, activeAlertPacket.g, activeAlertPacket.b, isTest);

    DEBUG_PRINTF(">>> ALERT FIRED! Seq=%u Zone=%u Net=0x%04X Pat=%u Dur=%dms | Color=#%02X%02X%02X | MAD: %.0f\n",
                 activeAlertPacket.seqId, activeAlertPacket.leaderId, activeAlertPacket.networkId,
                 activeAlertPacket.patternId, activeAlertPacket.durationMs,
                 activeAlertPacket.r, activeAlertPacket.g, activeAlertPacket.b,
                 isTest ? 0.0f : lastTriggerMAD);
}

// Same shout is still going. Keep the color and let followers continue the
// animation they already started instead of rolling a new party color.
inline void extendActiveAlert() {
    if (alertTiming.limited) {
        return;
    }
    unsigned long now = millis();
    uint32_t nextMs = alertTiming.extend(now, duration);
    if (alertTiming.limited) {
        recordDiagEvent(DIAG_ALERT_LIMIT, 0, 0, 0, 0, alertTiming.remaining(now), nullptr, 0);
    }
    if (!nextMs) {
        return;
    }
#ifdef LEGACY_FOLLOWER_SUPPORT
    legacyAlertStartMs = now;
    activeLegacyMsg.durationMs = nextMs;
#endif
    activeAlertPacket.brightness = (uint8_t)constrain(brightness, 10, 100);
    activeAlertPacket.speedX10   = speedX10;
    activeAlertPacket.durationMs = nextMs;
    activeAlertPacket.ttl        = 2;
    alertSeqCounter++;
    activeAlertPacket.seqId = alertSeqCounter;

    sendAlertPacketNow();
    burstPacketsRemaining = 1;
    nextBurstPacketMs = millis() + 12;
}

inline void serviceEspNow(unsigned long now) {
    if (!espNowReady) serviceEspNowLink(now);

    if (burstPacketsRemaining > 0 && (long)(now - nextBurstPacketMs) >= 0) {
        sendAlertPacketNow();
        burstPacketsRemaining--;
        nextBurstPacketMs = now + 12;
    }

#ifdef LEGACY_FOLLOWER_SUPPORT
    // Dynamic rainbow color stepping for legacy Followers during an active Party Mode alert
    if (!partyMode) {
        nextLegacyPartyShiftMs = 0;
    }
    if (nextLegacyPartyShiftMs != 0 && (long)(now - nextLegacyPartyShiftMs) >= 0) {
        uint32_t remainingMs = remainingAlertMs(legacyAlertStartMs, activeAlertPacket.durationMs, now);
        if (remainingMs > 250) {
            legacyPartyHue = (legacyPartyHue + 85) % 360;
            uint8_t pr = 0, pg = 0, pb = 0;
            hsvToRgb(legacyPartyHue, 255, 255, pr, pg, pb);
            float bScale = constrain(brightness, 10, 100) / 100.0f;
            activeLegacyMsg.msgType    = 0x01;
            activeLegacyMsg.durationMs = (uint16_t)remainingMs;
            activeLegacyMsg.r          = (uint8_t)(pr * bScale);
            activeLegacyMsg.g          = (uint8_t)(pg * bScale);
            activeLegacyMsg.b          = (uint8_t)(pb * bScale);
            sendEspNow(ESPNOW_BROADCAST_MAC, (uint8_t*)&activeLegacyMsg, sizeof(activeLegacyMsg));
            nextLegacyPartyShiftMs = now + 1025;
        } else {
            nextLegacyPartyShiftMs = 0;
        }
    }
#endif

    ReceivedFrame frame;
    for (int i = 0; i < 4 && xQueueReceive(receiveQueue, &frame, 0) == pdTRUE; i++) {
        processReceivedFrame(frame.mac, frame.payload, frame.len);
    }

    if (nvsSaveFollowersPending) {
        nvsSaveFollowersPending = false;
        for (int i = 0; i < pairedFollowerCount; i++) {
            addOrUpdateFollowerPeer(pairedFollowers[i].mac);
        }
        savePairedFollowers();
    }
}
