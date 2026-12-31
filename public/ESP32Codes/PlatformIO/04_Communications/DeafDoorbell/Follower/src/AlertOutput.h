#pragma once
#include "Animations.h"

// ===== VOLATILE ISR/CALLBACK LATCHES =====
inline volatile bool newAlertPending  = false;
inline DoorbellPacket latchedAlertPkt;

// ============================================================
//  Alert Start / Stop (Immediate Frame 0 Execution)
// ============================================================
inline void applyLatchedAlert(unsigned long now) {
    DoorbellPacket pkt;
    // Clear the flag before the copy so a packet that arrives mid-copy is kept for the next loop.
    noInterrupts();
    newAlertPending = false;
    memcpy(&pkt, (const void*)&latchedAlertPkt, sizeof(pkt));
    interrupts();

    uint32_t elapsed = now - alertStartMs;
    bool sameLook = (pkt.patternId == currentPattern && pkt.partyMode == currentPartyMode &&
                     pkt.r == currentColor.r && pkt.g == currentColor.g && pkt.b == currentColor.b);
    bool showStillRunning = isFlashing && elapsed < currentDuration;
    bool showJustEnded = !isFlashing && recentShow.pending(uptimeMs());
    if (sameLook && (showStillRunning || showJustEnded)) {
        uint32_t extended = elapsed + pkt.durationMs;
        if (extended < elapsed) extended = 0xFFFFFFFFUL;
        if (extended > currentDuration) currentDuration = extended;
        currentBrightness = constrain(pkt.brightness, 10, 100);
        isFlashing = true;
        recentShow = {};
        matrixBlankPending = false;
        FastLED.setBrightness((uint8_t)(currentBrightness * 255 / 100));
        return;
    }

    currentPattern    = pkt.patternId;
    currentDuration   = pkt.durationMs;
    currentBrightness = constrain(pkt.brightness, 10, 100);
    currentSpeed      = max(0.4f, (float)pkt.speedX10 / 10.0f);
    currentColor      = CRGB(pkt.r, pkt.g, pkt.b);
    currentPartyMode  = pkt.partyMode;
    partyStartHue     = rgb2hsv_approximate(currentColor).hue;
    alertStartMs      = now;
    recentShow = {};
    isFlashing        = true;

    FastLED.setBrightness((uint8_t)(currentBrightness * 255 / 100));
    digitalWrite(MOTOR_PIN, HIGH);
    digitalWrite(ONBOARD_LED, LOW);

    // Render Frame 0 immediately without waiting for the 16ms frame limiter!
    renderAlertFrame(now, true);

    DEBUG_PRINTF(">>> ALERT START: Pattern=%d, Dur=%lums, Bri=%d%%, Speed=%.1fx, Party=%d, Color=#%02X%02X%02X\n",
                 currentPattern, (unsigned long)currentDuration, currentBrightness, currentSpeed, currentPartyMode,
                 currentColor.r, currentColor.g, currentColor.b);
}

// Rhythmic double-pulse haptic motor cadence (250ms ON, 120ms OFF, 250ms ON, 380ms OFF)
inline void serviceHapticMotor(unsigned long now) {
    digitalWrite(MOTOR_PIN, doorbell::motorOn(now, alertStartMs) ? HIGH : LOW);
}

inline void stopAlert() {
    isFlashing = false;
    recentShow.arm(uptimeMs(), 201);
    digitalWrite(MOTOR_PIN, LOW);
    digitalWrite(ONBOARD_LED, HIGH);
    fill_solid(leds, LED_COUNT, CRGB::Black);
    matrixBlankPending = true;
    showMatrix();
    DEBUG_PRINTLN("Alert ended.");
}
