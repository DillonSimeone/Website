#include <FieldTrace.h>
#pragma once
#include <StorageSchema.h>
// ─── Brownout Lockout + Onboard Blue LED Status (GPIO 8, active LOW) ────────
static Preferences g_pwrPrefs;
static uint32_t    g_brownoutCount    = 0;
static bool        g_brownoutLockout  = false;
static uint32_t    g_bootMs           = 0;
static bool        g_brownoutCleared  = false;
static int         g_lastResetReason  = 0;

static constexpr int      kStatusLedPin          = 8;
static constexpr uint32_t kBrownoutLockThreshold = 2;
static constexpr uint32_t kBrownoutClearMs       = 10000;

static const char* resetReasonLabel(int r) {
    return shared_wifi::resetReasonLabel(r);
}

static bool statusLedAvailable() {
#ifdef EMBER_C6
    return false;
#else
    return settings.pixelPin != kStatusLedPin &&
           settings.mirrorA != kStatusLedPin &&
           settings.mirrorB != kStatusLedPin &&
           settings.micBCLK != kStatusLedPin &&
           settings.micWS != kStatusLedPin &&
           settings.micData != kStatusLedPin &&
           settings.micSel != kStatusLedPin &&
           settings.micGndPin != kStatusLedPin;
#endif
}

static void setStatusLedLevel(uint8_t level) {
    if (!statusLedAvailable()) return;
    // ESP32-C3 onboard blue LED is active LOW (0 = full bright, 255 = off).
    analogWrite(kStatusLedPin, 255 - level);
}

static bool initBrownoutGuard() {
    g_lastResetReason = (int)esp_reset_reason();
    g_bootMs = millis();
    if (!storageSchema::open(g_pwrPrefs, "ember_pwr", false, 1)) {
        C3_TRACE(Serial.println("[pwr] NVS unavailable or unsupported"));
        return false;
    }
    g_brownoutCount = g_pwrPrefs.getUInt("brownouts", 0);

    if (g_lastResetReason == ESP_RST_BROWNOUT) {
        g_brownoutCount++;
        g_pwrPrefs.putUInt("brownouts", g_brownoutCount);
        g_brownoutLockout = (g_brownoutCount >= kBrownoutLockThreshold);
        C3_TRACE(Serial.printf("[pwr] brownout detected! count=%lu lockout=%d\n",
                      (unsigned long)g_brownoutCount, g_brownoutLockout ? 1 : 0));
    } else if (g_lastResetReason == ESP_RST_POWERON || g_lastResetReason == ESP_RST_EXT ||
               g_lastResetReason == ESP_RST_SW
#ifdef ESP_RST_USB
               || g_lastResetReason == ESP_RST_USB
#endif
    ) {
        // Intentional/clean power cycle clears lockout automatically.
        g_brownoutLockout = false;
        if (g_brownoutCount != 0) {
            g_brownoutCount = 0;
            g_pwrPrefs.putUInt("brownouts", 0);
        }
        C3_TRACE(Serial.printf("[pwr] reset=%s (clean boot, lockout cleared)\n",
                      resetReasonLabel(g_lastResetReason)));
    } else {
        g_brownoutLockout = (g_brownoutCount >= kBrownoutLockThreshold);
        C3_TRACE(Serial.printf("[pwr] reset=%s brownouts=%lu lockout=%d (preserved across fault reset)\n",
                      resetReasonLabel(g_lastResetReason),
                      (unsigned long)g_brownoutCount, g_brownoutLockout ? 1 : 0));
    }

    if (statusLedAvailable()) {
        pinMode(kStatusLedPin, OUTPUT);
        setStatusLedLevel(0);
    }
    return true;
}

static void startBrownoutRamp() {
    g_bootMs = millis();
    g_brownoutCleared = false;
    if (g_brownoutLockout) {
        C3_TRACE(Serial.println("[pwr] BROWNOUT LOCKOUT active: LED strip forced OFF, onboard LED signaling BROWN OUT"));
    }
}

static void resetBrownoutGuard() {
    g_brownoutCount = 0;
    g_brownoutLockout = false;
    g_brownoutCleared = true;
    g_pwrPrefs.putUInt("brownouts", 0);
    setStatusLedLevel(0);
    C3_TRACE(Serial.println("[pwr] brownout lockout cleared"));
}

struct LedStep { uint16_t ms; uint8_t startLvl; uint8_t endLvl; };

static uint8_t sampleBrownoutLedPattern(uint32_t tMs) {
    // Pattern: pulse -> flick flick flick -> fade -> Morse "BROWN OUT" -> pause
    static const LedStep kSeq[] = {
        // Pulse
        { 300,   0, 255 }, { 300, 255,   0 },
        { 220,   0,   0 },
        // Flick flick flick
        {  55, 255, 255 }, {  65,   0,   0 },
        {  55, 255, 255 }, {  65,   0,   0 },
        {  55, 255, 255 }, { 140,   0,   0 },
        // Fade
        {  80,   0, 255 }, { 700, 255,   0 },
        { 300,   0,   0 },
        // Morse "BROWN OUT" (unit = 110ms)
        // B: -...
        { 330, 255, 255 }, { 110, 0, 0 }, { 110, 255, 255 }, { 110, 0, 0 },
        { 110, 255, 255 }, { 110, 0, 0 }, { 110, 255, 255 }, { 330, 0, 0 },
        // R: .-.
        { 110, 255, 255 }, { 110, 0, 0 }, { 330, 255, 255 }, { 110, 0, 0 },
        { 110, 255, 255 }, { 330, 0, 0 },
        // O: ---
        { 330, 255, 255 }, { 110, 0, 0 }, { 330, 255, 255 }, { 110, 0, 0 },
        { 330, 255, 255 }, { 330, 0, 0 },
        // W: .--
        { 110, 255, 255 }, { 110, 0, 0 }, { 330, 255, 255 }, { 110, 0, 0 },
        { 330, 255, 255 }, { 330, 0, 0 },
        // N: -. (followed by word gap)
        { 330, 255, 255 }, { 110, 0, 0 }, { 110, 255, 255 }, { 770, 0, 0 },
        // O: ---
        { 330, 255, 255 }, { 110, 0, 0 }, { 330, 255, 255 }, { 110, 0, 0 },
        { 330, 255, 255 }, { 330, 0, 0 },
        // U: ..-
        { 110, 255, 255 }, { 110, 0, 0 }, { 110, 255, 255 }, { 110, 0, 0 },
        { 330, 255, 255 }, { 330, 0, 0 },
        // T: -
        { 330, 255, 255 }, { 700, 0, 0 },
    };
    static uint32_t totalMs = 0;
    if (totalMs == 0) {
        for (const auto& st : kSeq) totalMs += st.ms;
    }
    uint32_t pos = tMs % totalMs;
    for (const auto& st : kSeq) {
        if (pos < st.ms) {
            if (st.startLvl == st.endLvl) return st.startLvl;
            return (uint8_t)(st.startLvl + ((int)st.endLvl - (int)st.startLvl) * (int)pos / (int)st.ms);
        }
        pos -= st.ms;
    }
    return 0;
}

static void serviceBrownoutGuard(unsigned long now) {
    if (g_brownoutLockout) {
        setStatusLedLevel(sampleBrownoutLedPattern((uint32_t)(now - g_bootMs)));
        return;
    }
    if (!g_brownoutCleared && g_brownoutCount > 0 && (uint32_t)(now - g_bootMs) >= kBrownoutClearMs) {
        g_brownoutCount = 0;
        g_brownoutCleared = true;
        g_pwrPrefs.putUInt("brownouts", 0);
        C3_TRACE(Serial.println("[pwr] stable boot: brownout counter cleared"));
    }
}
