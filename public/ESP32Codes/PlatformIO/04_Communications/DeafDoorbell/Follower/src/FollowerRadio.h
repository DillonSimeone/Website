#pragma once
#include "AlertOutput.h"

#include <Arduino.h>
#include <WiFi.h>
#include <esp_now.h>
#include <esp_wifi.h>

inline volatile bool pairOfferPending = false;
inline PairOfferPacket latchedOfferPkt;

// ===== MESH RELAY (STORE-AND-FORWARD) =====
// Written on the Wi-Fi task and read on the loop task.
inline volatile bool relayPending = false;
inline volatile DoorbellPacket relayPacket;
inline volatile unsigned long relaySendTimeMs = 0;

// ============================================================
//  ESP-NOW Receive Callback (Ultra-Fast & Non-Blocking)
// ============================================================
inline void onDataRecv(const uint8_t *mac, const uint8_t *data, int len) {
    if (len < 2 || !data) return;
    if (data[0] != DEAF_DOORBELL_MAGIC) return;

    uint8_t msgType = data[1];

    // Case 1: Doorbell Alert Packet
    if (msgType == MSG_ALERT && len >= (int)sizeof(DoorbellPacket)) {
        DoorbellPacket pkt;
        memcpy(&pkt, data, sizeof(pkt));

        // Network ID isolation check (accept if matching networkId or unpaired)
        if (isPaired && pkt.networkId != myNetworkId) return;

        // Deduplication check
        if (isDuplicateAlert(pkt.networkId, pkt.leaderId, pkt.seqId)) return;

        recordAlert(pkt.networkId, pkt.leaderId, pkt.seqId);

#ifndef REPEATER_ONLY
        // Area limits what this follower shows. It still repeats the alert for the rest of the house.
        bool playsHere = (myTriggerArea == 0 || pkt.leaderId == 0 || pkt.leaderId == myTriggerArea);
        if (playsHere) {
            digitalWrite(MOTOR_PIN, HIGH);
            digitalWrite(ONBOARD_LED, LOW);
            noInterrupts();
            memcpy((void*)&latchedAlertPkt, &pkt, sizeof(pkt));
            newAlertPending = true;
            interrupts();
        }
#endif

        // Mesh repeating: if TTL > 0, schedule relay with randomized jitter
        if (pkt.ttl > 0) {
            DoorbellPacket outbound = pkt;
            outbound.ttl--;
            unsigned long sendAt = millis() + (unsigned long)random(15, 40);
            noInterrupts();
            memcpy((void*)&relayPacket, &outbound, sizeof(outbound));
            relaySendTimeMs = sendAt;
            relayPending = true;
            interrupts();
        }
    }

    // Case 2: Pair Offer from Leader (deferred to loop() so NVS + animation don't block Wi-Fi task)
    else if (msgType == MSG_PAIR_OFFER && len >= (int)sizeof(PairOfferPacket)) {
        PairOfferPacket offer;
        memcpy(&offer, data, sizeof(offer));

        if (memcmp(offer.targetMac, myMac, 6) == 0) {
            noInterrupts();
            memcpy((void*)&latchedOfferPkt, &offer, sizeof(offer));
            pairOfferPending = true;
            interrupts();
        }
    }
}

// ============================================================
//  Deferred Services (Mesh Relay, Pair Offer)
// ============================================================
#ifdef REPEATER_ONLY
static unsigned long repeaterLedOffMs = 0;
#endif

inline void serviceMeshRelay(unsigned long now) {
    DoorbellPacket outbound;
    bool sendNow = false;
    noInterrupts();
    if (relayPending && (long)(now - relaySendTimeMs) >= 0) {
        memcpy(&outbound, (const void*)&relayPacket, sizeof(outbound));
        relayPending = false;
        sendNow = true;
    }
    interrupts();
    if (sendNow) {
        sendEspNowBroadcast((uint8_t*)&outbound, sizeof(outbound));
#ifdef REPEATER_ONLY
        digitalWrite(ONBOARD_LED, LOW);
        repeaterLedOffMs = millis() + 120;
#endif
    }
}

inline void servicePairOffer() {
    if (!pairOfferPending) return;
    PairOfferPacket offer;
    noInterrupts();
    pairOfferPending = false;
    memcpy(&offer, (const void*)&latchedOfferPkt, sizeof(offer));
    interrupts();

    DEBUG_PRINTF(">>> Received PAIR OFFER! Net:0x%04X, Area:%u\n", offer.networkId, offer.triggerArea);
    saveNetworkId(offer.networkId);
    saveTriggerArea(offer.triggerArea);

    // Send confirmation ACK immediately before playing confirmation animation
    PairBeaconPacket ack;
    ack.magic = DEAF_DOORBELL_MAGIC;
    ack.msgType = MSG_PAIR_CONFIRM;
    memcpy(ack.followerMac, myMac, 6);
    ack.firmwareVer = PROTOCOL_VERSION;
    sendEspNowBroadcast((uint8_t*)&ack, sizeof(ack));

    if (!isFlashing && !newAlertPending) {
        playPairConfirmation();
    }
}

inline bool tryInitEspNow() {
    if (!startRadio(WIFI_IF_STA, onDataRecv)) {
        return false;
    }
    if (nextHeartbeatMs == 0) {
        nextHeartbeatMs = millis() + 1000UL + (unsigned long)random(0, 4000);
    }
    return true;
}

inline void serviceEspNowLink(unsigned long now) {
    if (espNowReady) return;
    if (lastEspNowAttemptMs != 0 && (now - lastEspNowAttemptMs) < 3000UL) return;
    lastEspNowAttemptMs = now;
    tryInitEspNow();
}

inline void serviceHeartbeat(unsigned long now) {
    if (!isPaired || isFlashing || !espNowReady) return;
    if (nextHeartbeatMs != 0 && (long)(now - nextHeartbeatMs) < 0) return;

    HeartbeatPacket hb = {};
    hb.magic = DEAF_DOORBELL_MAGIC;
    hb.msgType = MSG_HEARTBEAT;
    hb.networkId = myNetworkId;
    memcpy(hb.followerMac, myMac, 6);
    hb.firmwareVer = PROTOCOL_VERSION;
    sendEspNowBroadcast((uint8_t *)&hb, sizeof(hb));
    nextHeartbeatMs = now + 60000UL + (unsigned long)random(0, 8000);
}
