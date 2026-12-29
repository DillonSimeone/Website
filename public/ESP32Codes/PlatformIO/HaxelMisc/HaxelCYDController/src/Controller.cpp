#include "Controller.h"

#include "Theme.h"

const char* const Controller::kBuiltinPatterns[] = {
    "Sine", "Pulse", "Breath", "Heartbeat", "Rumble", "Tap",
    "Ramp", "Staccato", "Ocean", "Metronome", "Cascade",
    "BassPunch", "EnvelopeFollow", "SpectrumPulse", "BeatSync",
    "TrebleSpark", "MidPresence", "AcceleratingBuzz", "BouncingDecay",
    "TimeSwell", "LinearFade", "DeceleratingPulse", "DopplerSweep",
    "FibonacciBeat", "SawTremolo"
};

bool Controller::stateEquals(const HaxelState& a, const HaxelState& b) {
    if (a.valid != b.valid || a.on != b.on || a.mute != b.mute) return false;
    if (a.audioReactive != b.audioReactive) return false;
    if (a.audioEnabled != b.audioEnabled || a.audioSource != b.audioSource) return false;
    if (a.i2sBclk != b.i2sBclk || a.i2sWs != b.i2sWs || a.i2sSd != b.i2sSd || a.adcPin != b.adcPin) return false;
    if (a.maxPin != b.maxPin) return false;
    if (fabsf(a.intensity - b.intensity) > 0.002f) return false;
    if (fabsf(a.speed - b.speed) > 0.005f) return false;
    if (fabsf(a.freq - b.freq) > 0.4f) return false;
    if (fabsf(a.audioGain - b.audioGain) > 0.05f) return false;
    if (strcmp(a.pattern, b.pattern) != 0) return false;
    for (int i = 0; i < 8; ++i) {
        if (a.channels[i] != b.channels[i]) return false;
        if (a.driverPins[i] != b.driverPins[i]) return false;
        const ChannelDetail& ca = a.chDetails[i];
        const ChannelDetail& cb = b.chDetails[i];
        if (ca.on != cb.on || ca.synced != cb.synced) return false;
        if (fabsf(ca.intensity - cb.intensity) > 0.005f) return false;
        if (fabsf(ca.speed - cb.speed) > 0.01f) return false;
        if (fabsf(ca.startupFloor - cb.startupFloor) > 0.005f) return false;
        if (fabsf(ca.ceiling - cb.ceiling) > 0.005f) return false;
        if (strcmp(ca.patternOverride, cb.patternOverride) != 0) return false;
    }
    return true;
}

int Controller::findPatternIndex(const char* name) {
    for (int i = 0; i < kPatternCount; ++i) {
        if (strcmp(kBuiltinPatterns[i], name) == 0) return i;
    }
    return 0;
}

void Controller::begin() {
    Serial.begin(115200);
    Serial.println("\n[CYD] Haxel BLE Controller booting...");

    pinMode(TFT_BL, OUTPUT);
    digitalWrite(TFT_BL, HIGH);

    tft.init();
    tft.setRotation(1);
    tft.fillScreen(C_BG);

    touchSPI.begin(XPT2046_CLK, XPT2046_MISO, XPT2046_MOSI, XPT2046_CS);
    touch.begin(touchSPI);
    touch.setRotation(1);

    ble.begin();
    ble.startScan(4);
    drawCurrentTab(true);
}

void Controller::refresh() {
    ble.pump();

    if (ble.consumeConnDirty()) {
        drawCurrentTab(true);
    }
    if (ble.consumeScanDirty() && currentTab == TAB_UNITS) {
        drawCurrentTab(true);
    }
    if (ble.consumeStateDirty()) {
        if (activeSlider == -1 && !stateEquals(uiState, ble.state())) {
            HaxelState incoming = ble.state();
            if (audioConfigDirty) {
                incoming.audioEnabled = uiState.audioEnabled;
                incoming.audioSource = uiState.audioSource;
                incoming.i2sBclk = uiState.i2sBclk;
                incoming.i2sWs = uiState.i2sWs;
                incoming.i2sSd = uiState.i2sSd;
                incoming.adcPin = uiState.adcPin;
            }
            if (pinsConfigDirty) {
                memcpy(incoming.driverPins, uiState.driverPins, sizeof(uiState.driverPins));
            }
            if (millis() - lastChEditMs < 600) {
                memcpy(incoming.chDetails, uiState.chDetails, sizeof(uiState.chDetails));
            }
            uiState = incoming;
            if (currentTab != TAB_UNITS) {
                drawCurrentTab(false);
            }
        }
    }
}
