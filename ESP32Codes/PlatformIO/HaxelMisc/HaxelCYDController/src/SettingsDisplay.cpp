#include "Controller.h"

#include "Theme.h"

void Controller::drawPinStepper(int x, int y, int w, int h, const char* label, int8_t pin) {
    tft.fillRoundRect(x, y, w, h, 4, C_CARD);
    tft.drawRoundRect(x, y, w, h, 4, C_BORDER);

    tft.setTextDatum(TC_DATUM);
    tft.setTextColor(C_MUTED, C_CARD);
    tft.drawString(label, x + w / 2, y + 3, 2);

    int btnW = 24;
    tft.fillRoundRect(x + 3, y + h - 24, btnW, 21, 3, C_TAB_ACT);
    tft.fillRoundRect(x + w - btnW - 3, y + h - 24, btnW, 21, 3, C_TAB_ACT);

    tft.setTextDatum(MC_DATUM);
    tft.setTextColor(C_ACCENT, C_TAB_ACT);
    tft.drawString("-", x + 3 + btnW / 2, y + h - 14, 2);
    tft.drawString("+", x + w - 3 - btnW / 2, y + h - 14, 2);

    char pbuf[8];
    formatPin(pin, pbuf, sizeof(pbuf));
    tft.setTextColor(C_TEXT, C_CARD);
    tft.drawString(pbuf, x + w / 2, y + h - 14, 2);
}

void Controller::drawAudioTab(bool clearBg) {
    if (!ble.isConnected()) {
        tft.fillRect(0, 33, 320, 207, C_BG);
        drawNotConnectedPrompt();
        return;
    }
    if (clearBg) tft.fillRect(0, 33, 320, 207, C_BG);

    tft.fillRoundRect(8, 37, 74, 26, 4, C_TAB_ACT);
    tft.drawRoundRect(8, 37, 74, 26, 4, C_BORDER);
    tft.setTextDatum(MC_DATUM);
    tft.setTextColor(C_ACCENT, C_TAB_ACT);
    tft.drawString("< BACK", 45, 50, 2);

    tft.setTextColor(C_TEXT, C_BG);
    tft.drawString("AUDIO", 142, 50, 2);

    uint16_t arCol = uiState.audioReactive ? C_GREEN : C_CARD;
    tft.fillRoundRect(198, 37, 114, 26, 4, arCol);
    tft.drawRoundRect(198, 37, 114, 26, 4, uiState.audioReactive ? C_GREEN : C_BORDER);
    tft.setTextColor(uiState.audioReactive ? C_BG : C_TEXT, arCol);
    tft.drawString(uiState.audioReactive ? "REACT: ON" : "REACT: OFF", 255, 50, 2);

    const char* srcLabels[3] = {"NONE", "ANALOG", "I2S / SPI"};
    for (int i = 0; i < 3; ++i) {
        int sx = 8 + i * 103;
        bool act = (uiState.audioSource == i);
        uint16_t col = act ? C_ACCENT : C_CARD;
        tft.fillRoundRect(sx, 68, 98, 28, 4, col);
        tft.drawRoundRect(sx, 68, 98, 28, 4, act ? C_ACCENT : C_BORDER);
        tft.setTextColor(act ? C_BG : C_TEXT, col);
        tft.drawString(srcLabels[i], sx + 49, 82, 2);
    }

    tft.fillRect(8, 101, 304, 45, C_BG);
    if (uiState.audioSource == 1) {
        drawPinStepper(8, 101, 304, 44, "ANALOG ADC PIN", uiState.adcPin);
    } else if (uiState.audioSource == 2) {
        drawPinStepper(8, 101, 98, 44, "BCLK", uiState.i2sBclk);
        drawPinStepper(111, 101, 98, 44, "WS / LRC", uiState.i2sWs);
        drawPinStepper(214, 101, 98, 44, "SD / DIN", uiState.i2sSd);
    } else {
        tft.fillRoundRect(8, 101, 304, 44, 4, C_CARD);
        tft.drawRoundRect(8, 101, 304, 44, 4, C_BORDER);
        tft.setTextColor(C_MUTED, C_CARD);
        tft.drawString("Audio Input Disabled", 160, 123, 2);
    }

    char gbuf[16];
    snprintf(gbuf, sizeof(gbuf), "%.1fx", uiState.audioGain);
    drawSlider(8, 150, 304, 42, "GAIN", gbuf, (uiState.audioGain - 0.1f) / 9.9f, C_AMBER);

    uint16_t appCol = audioConfigDirty ? C_GREEN : C_TAB_ACT;
    tft.fillRoundRect(8, 197, 304, 35, 5, appCol);
    tft.drawRoundRect(8, 197, 304, 35, 5, audioConfigDirty ? C_GREEN : C_ACCENT);
    tft.setTextDatum(MC_DATUM);
    tft.setTextColor(audioConfigDirty ? C_BG : C_ACCENT, appCol);
    tft.drawString("APPLY AUDIO & REBOOT", 160, 214, 2);
}

void Controller::drawPinsTab(bool clearBg) {
    if (!ble.isConnected()) {
        tft.fillRect(0, 33, 320, 207, C_BG);
        drawNotConnectedPrompt();
        return;
    }
    if (clearBg) tft.fillRect(0, 33, 320, 207, C_BG);

    // Channel selector 1..8 (y: 38..76)
    for (int i = 0; i < 8; ++i) {
        int cx = 8 + i * 38;
        bool sel = (selectedChannel == i);
        bool en = uiState.channels[i];
        bool indep = !uiState.chDetails[i].synced;
        uint16_t bg = sel ? C_ACCENT : C_CARD;
        uint16_t border = sel ? C_TEXT : (en ? C_GREEN : C_BORDER);
        tft.fillRoundRect(cx, 38, 34, 38, 4, bg);
        tft.drawRoundRect(cx, 38, 34, 38, 4, border);

        tft.setTextDatum(MC_DATUM);
        tft.setTextColor(sel ? C_BG : C_TEXT, bg);
        char chStr[6];
        snprintf(chStr, sizeof(chStr), "%d%s", i + 1, indep ? "*" : "");
        tft.drawString(chStr, cx + 17, 51, 2);

        char pbuf[6];
        formatPin(uiState.driverPins[i], pbuf, sizeof(pbuf));
        tft.setTextColor(sel ? C_BG : (en ? C_GREEN : C_MUTED), bg);
        tft.drawString(pbuf, cx + 17, 67, 1);
    }

    // Selected channel detail card (y: 84..184)
    tft.fillRoundRect(8, 84, 304, 100, 5, C_CARD);
    tft.drawRoundRect(8, 84, 304, 100, 5, C_BORDER);

    char titleBuf[24];
    snprintf(titleBuf, sizeof(titleBuf), "CH %d PIN", selectedChannel + 1);
    tft.setTextDatum(ML_DATUM);
    tft.setTextColor(C_TEXT, C_CARD);
    tft.drawString(titleBuf, 16, 104, 2);

    // [SET] button next to [CH: ON/OFF]
    bool indep = !uiState.chDetails[selectedChannel].synced;
    uint16_t setCol = indep ? C_AMBER : C_TAB_ACT;
    tft.fillRoundRect(130, 91, 74, 26, 4, setCol);
    tft.drawRoundRect(130, 91, 74, 26, 4, indep ? C_AMBER : C_ACCENT);
    tft.setTextDatum(MC_DATUM);
    tft.setTextColor(indep ? C_BG : C_ACCENT, setCol);
    tft.drawString("SET", 167, 104, 2);

    bool chOn = uiState.channels[selectedChannel];
    uint16_t enCol = chOn ? C_GREEN : C_RED;
    tft.fillRoundRect(210, 91, 92, 26, 4, enCol);
    tft.setTextColor(C_TEXT, enCol);
    tft.drawString(chOn ? "CH: ON" : "CH: OFF", 256, 104, 2);

    // Pin stepper row: [-5] [-1] [GPIO XX] [+1] [+5]
    tft.fillRoundRect(18, 130, 44, 42, 4, C_TAB_ACT);
    tft.fillRoundRect(68, 130, 44, 42, 4, C_TAB_ACT);
    tft.fillRoundRect(208, 130, 44, 42, 4, C_TAB_ACT);
    tft.fillRoundRect(258, 130, 44, 42, 4, C_TAB_ACT);

    tft.setTextColor(C_ACCENT, C_TAB_ACT);
    tft.drawString("-5", 40, 151, 2);
    tft.drawString("-1", 90, 151, 2);
    tft.drawString("+1", 230, 151, 2);
    tft.drawString("+5", 280, 151, 2);

    char gpioBuf[12];
    int8_t curPin = uiState.driverPins[selectedChannel];
    if (curPin < 0) snprintf(gpioBuf, sizeof(gpioBuf), "NONE");
    else snprintf(gpioBuf, sizeof(gpioBuf), "GPIO %d", (int)curPin);
    tft.setTextColor(C_TEXT, C_CARD);
    tft.drawString(gpioBuf, 160, 151, 4);

    // Bottom row: [APPLY PINS & REBOOT] + [DISCONN]
    uint16_t appCol = pinsConfigDirty ? C_GREEN : C_TAB_ACT;
    tft.fillRoundRect(8, 194, 200, 38, 5, appCol);
    tft.drawRoundRect(8, 194, 200, 38, 5, pinsConfigDirty ? C_GREEN : C_ACCENT);
    tft.setTextColor(pinsConfigDirty ? C_BG : C_ACCENT, appCol);
    tft.drawString("APPLY PINS & REBOOT", 108, 213, 2);

    tft.fillRoundRect(216, 194, 96, 38, 5, C_CARD);
    tft.drawRoundRect(216, 194, 96, 38, 5, C_AMBER);
    tft.setTextColor(C_AMBER, C_CARD);
    tft.drawString("DISCONN", 264, 213, 2);
}

void Controller::drawChSettingsTab(bool clearBg) {
    if (!ble.isConnected()) {
        tft.fillRect(0, 33, 320, 207, C_BG);
        drawNotConnectedPrompt();
        return;
    }
    if (clearBg) tft.fillRect(0, 33, 320, 207, C_BG);

    const ChannelDetail& cd = uiState.chDetails[selectedChannel];

    // Header: [< BACK], CH X, [SYNCED / INDEP]
    tft.fillRoundRect(8, 37, 74, 26, 4, C_TAB_ACT);
    tft.drawRoundRect(8, 37, 74, 26, 4, C_BORDER);
    tft.setTextDatum(MC_DATUM);
    tft.setTextColor(C_ACCENT, C_TAB_ACT);
    tft.drawString("< BACK", 45, 50, 2);

    char title[16];
    snprintf(title, sizeof(title), "CH %d SET", selectedChannel + 1);
    tft.setTextColor(C_TEXT, C_BG);
    tft.drawString(title, 138, 50, 2);

    uint16_t syCol = cd.synced ? C_CARD : C_AMBER;
    tft.fillRoundRect(194, 37, 118, 26, 4, syCol);
    tft.drawRoundRect(194, 37, 118, 26, 4, cd.synced ? C_BORDER : C_AMBER);
    tft.setTextColor(cd.synced ? C_TEXT : C_BG, syCol);
    tft.drawString(cd.synced ? "SYNC: MASTER" : "INDEPENDENT", 253, 50, 2);

    // 4 compact sliders in 2x2 grid (y: 68..182)
    char buf[16];
    snprintf(buf, sizeof(buf), "%d%%", (int)roundf(cd.intensity * 100.0f));
    drawSlider(8, 68, 148, 54, "INTENS", buf, cd.intensity, C_ACCENT);

    snprintf(buf, sizeof(buf), "%.2fx", cd.speed);
    drawSlider(164, 68, 148, 54, "SPEED", buf, (cd.speed - 0.25f) / 3.75f, C_GREEN);

    snprintf(buf, sizeof(buf), "%d%%", (int)roundf(cd.startupFloor * 100.0f));
    drawSlider(8, 128, 148, 54, "FLOOR", buf, cd.startupFloor, C_AMBER);

    snprintf(buf, sizeof(buf), "%d%%", (int)roundf(cd.ceiling * 100.0f));
    drawSlider(164, 128, 148, 54, "CEIL", buf, cd.ceiling, C_RED);

    // Pattern override selector (y: 189..232)
    tft.fillRoundRect(8, 189, 304, 42, 5, C_CARD);
    tft.drawRoundRect(8, 189, 304, 42, 5, C_BORDER);
    tft.fillRoundRect(12, 193, 38, 34, 4, C_TAB_ACT);
    tft.fillRoundRect(270, 193, 38, 34, 4, C_TAB_ACT);
    tft.setTextDatum(MC_DATUM);
    tft.setTextColor(C_ACCENT, C_TAB_ACT);
    tft.drawString("<", 31, 210, 2);
    tft.drawString(">", 289, 210, 2);

    const char* patStr = (cd.patternOverride[0] == '\0') ? "Pattern: Follow Master" : cd.patternOverride;
    tft.setTextColor(C_TEXT, C_CARD);
    tft.drawString(patStr, 160, 210, 2);
}

void Controller::drawCurrentTab(bool clearBg) {
    if (clearBg) drawTabBar();
    if (currentTab == TAB_UNITS) drawUnitsTab(clearBg);
    else if (currentTab == TAB_CONTROL) drawControlTab(clearBg);
    else if (currentTab == TAB_PINS) drawPinsTab(clearBg);
    else if (currentTab == TAB_AUDIO) drawAudioTab(clearBg);
    else drawChSettingsTab(clearBg);
}
