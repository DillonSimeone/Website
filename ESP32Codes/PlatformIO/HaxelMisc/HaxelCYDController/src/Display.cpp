#include "Controller.h"

#include "Theme.h"

void Controller::formatPin(int8_t pin, char* out, size_t len) {
    if (pin < 0) snprintf(out, len, "OFF");
    else snprintf(out, len, "%d", (int)pin);
}

void Controller::drawStatusDot() {
    uint16_t col = C_MUTED;
    if (ble.isConnected()) col = C_GREEN;
    else if (ble.isScanning()) col = C_AMBER;
    tft.fillRect(300, 0, 20, 32, C_CARD);
    tft.fillCircle(310, 16, 6, col);
}

void Controller::drawTabBar() {
    const char* labels[3] = {"1. UNITS", "2. CTRL", "3. PINS"};
    int activeIdx = (int)currentTab;
    if (currentTab == TAB_AUDIO) activeIdx = 1;
    else if (currentTab == TAB_CH_SETTINGS) activeIdx = 2;

    for (int i = 0; i < 3; ++i) {
        int x = i * 100;
        bool act = (activeIdx == i);
        tft.fillRect(x, 0, 100, 32, act ? C_TAB_ACT : C_CARD);
        tft.drawFastVLine(x + 99, 0, 32, C_BORDER);
        if (act) {
            tft.fillRect(x, 29, 100, 3, C_ACCENT);
        } else {
            tft.drawFastHLine(x, 31, 100, C_BORDER);
        }
        tft.setTextDatum(MC_DATUM);
        tft.setTextColor(act ? C_ACCENT : C_MUTED, act ? C_TAB_ACT : C_CARD);
        tft.drawString(labels[i], x + 50, 15, 2);
    }
    drawStatusDot();
}

void Controller::drawSlider(int x, int y, int w, int h, const char* label, const char* valStr, float norm, uint16_t fillCol) {
    norm = constrain(norm, 0.0f, 1.0f);
    tft.fillRoundRect(x, y, w, h, 4, C_CARD);
    tft.drawRoundRect(x, y, w, h, 4, C_BORDER);

    tft.setTextDatum(TL_DATUM);
    tft.setTextColor(C_TEXT, C_CARD);
    tft.drawString(label, x + 8, y + 4, 2);

    tft.setTextDatum(TR_DATUM);
    tft.setTextColor(C_ACCENT, C_CARD);
    tft.drawString(valStr, x + w - 8, y + 4, 2);

    int tx = x + 10;
    int tw = w - 20;
    int ty = y + h - 16;
    int th = 8;
    tft.fillRoundRect(tx, ty, tw, th, 3, C_BG);
    int fw = (int)(norm * tw);
    if (fw > 4) {
        tft.fillRoundRect(tx, ty, fw, th, 3, fillCol);
    }
    int kx = tx + fw;
    kx = constrain(kx, tx + 5, tx + tw - 5);
    tft.fillCircle(kx, ty + th / 2, 6, C_TEXT);
}

// Evaluate normalized 0..1 waveform sample for preview
float Controller::samplePatternPreview(const char* pat, float phase01) {
    float p = phase01 - floorf(phase01);
    if (strcmp(pat, "Pulse") == 0 || strcmp(pat, "Metronome") == 0) {
        return (p < 0.35f) ? 1.0f : 0.0f;
    }
    if (strcmp(pat, "Heartbeat") == 0) {
        if (p < 0.12f) return sinf((p / 0.12f) * PI);
        if (p > 0.22f && p < 0.34f) return 0.75f * sinf(((p - 0.22f) / 0.12f) * PI);
        return 0.0f;
    }
    if (strcmp(pat, "Ramp") == 0 || strcmp(pat, "SawTremolo") == 0) {
        return p;
    }
    if (strcmp(pat, "LinearFade") == 0 || strcmp(pat, "Tap") == 0) {
        return 1.0f - p;
    }
    if (strcmp(pat, "Staccato") == 0 || strcmp(pat, "FibonacciBeat") == 0) {
        return (fmodf(p * 4.0f, 1.0f) < 0.45f) ? 1.0f : 0.0f;
    }
    if (strcmp(pat, "Rumble") == 0) {
        return 0.5f + 0.45f * sinf(p * 2.0f * PI * 3.0f) * cosf(p * 2.0f * PI * 1.7f);
    }
    if (strcmp(pat, "Breath") == 0 || strcmp(pat, "Ocean") == 0 || strcmp(pat, "TimeSwell") == 0) {
        return 0.5f - 0.5f * cosf(p * 2.0f * PI);
    }
    // Default smooth Sine
    return 0.5f + 0.5f * sinf(p * 2.0f * PI);
}

void Controller::drawWaveformPanel() {
    const int wx = 210, wy = 82, ww = 102, wh = 150;
    tft.fillRoundRect(wx, wy, ww, wh, 5, C_CARD);
    tft.drawRoundRect(wx, wy, ww, wh, 5, C_BORDER);

    tft.setTextDatum(TC_DATUM);
    tft.setTextColor(C_MUTED, C_CARD);
    tft.drawString("WAVEFORM", wx + ww / 2, wy + 5, 2);

    const int gx = wx + 6;
    const int gw = ww - 12;
    const int gy = wy + 26;
    const int gh = wh - 48;
    tft.fillRect(gx, gy, gw, gh, C_BG);
    tft.drawFastHLine(gx, gy + gh / 2, gw, 0x2104);

    float amp = uiState.on ? uiState.intensity : 0.0f;
    float cycles = 1.0f + (uiState.speed - 0.25f) * 0.8f;
    uint16_t lineCol = uiState.on ? C_ACCENT : C_MUTED;

    int prevY = gy + gh - 4;
    for (int i = 0; i < gw; ++i) {
        float phase = ((float)i / (float)gw) * cycles;
        float v = samplePatternPreview(uiState.pattern, phase) * amp;
        int py = (gy + gh - 4) - (int)(v * (gh - 8));
        if (i > 0) {
            tft.drawLine(gx + i - 1, prevY, gx + i, py, lineCol);
        }
        prevY = py;
    }

    char infoBuf[20];
    snprintf(infoBuf, sizeof(infoBuf), "%dHz %.1fx", (int)roundf(uiState.freq), uiState.speed);
    tft.setTextDatum(BC_DATUM);
    tft.setTextColor(uiState.on ? C_GREEN : C_MUTED, C_CARD);
    tft.drawString(infoBuf, wx + ww / 2, wy + wh - 4, 2);
}

void Controller::drawNotConnectedPrompt() {
    tft.setTextDatum(MC_DATUM);
    tft.setTextColor(C_MUTED, C_BG);
    tft.drawString("No Haxel Unit Connected", 160, 110, 4);
    tft.fillRoundRect(85, 145, 150, 40, 6, C_ACCENT);
    tft.setTextColor(C_BG, C_ACCENT);
    tft.drawString("GO TO UNITS", 160, 165, 2);
}

void Controller::drawUnitsTab(bool clearBg) {
    if (clearBg) tft.fillRect(0, 33, 320, 207, C_BG);

    tft.setTextDatum(ML_DATUM);
    tft.setTextColor(C_TEXT, C_BG);
    tft.drawString("HAXEL UNITS", 10, 49, 2);

    uint16_t scanCol = ble.isScanning() ? C_AMBER : C_ACCENT;
    tft.fillRoundRect(222, 37, 90, 24, 4, scanCol);
    tft.setTextDatum(MC_DATUM);
    tft.setTextColor(C_BG, scanCol);
    tft.drawString(ble.isScanning() ? "SCANNING" : "RESCAN", 267, 49, 2);

    int count = ble.unitCount();
    if (count == 0) {
        tft.setTextDatum(MC_DATUM);
        tft.setTextColor(C_MUTED, C_BG);
        tft.drawString(ble.isScanning() ? "Searching for Haxel..." : "No Haxel units found", 160, 135, 2);
        return;
    }

    int showCount = count < 5 ? count : 5;
    for (int i = 0; i < showCount; ++i) {
        const HaxelUnit& u = ble.unit(i);
        int ry = 67 + i * 34;
        bool isConn = ble.isConnected() && (u.address == ble.connectedAddress());

        tft.fillRoundRect(8, ry, 304, 30, 5, C_CARD);
        tft.drawRoundRect(8, ry, 304, 30, 5, isConn ? C_GREEN : C_BORDER);

        tft.setTextDatum(ML_DATUM);
        tft.setTextColor(C_TEXT, C_CARD);
        tft.drawString(u.name, 16, ry + 15, 2);

        if (isConn) {
            tft.fillRoundRect(204, ry + 5, 52, 20, 3, C_GREEN);
            tft.setTextDatum(MC_DATUM);
            tft.setTextColor(C_BG, C_GREEN);
            tft.drawString("CONN", 230, ry + 15, 2);
        }

        char rssiBuf[16];
        snprintf(rssiBuf, sizeof(rssiBuf), "%ddBm", u.rssi);
        tft.setTextDatum(MR_DATUM);
        tft.setTextColor(C_MUTED, C_CARD);
        tft.drawString(rssiBuf, 304, ry + 15, 2);
    }
}

void Controller::drawControlTab(bool clearBg) {
    if (!ble.isConnected()) {
        tft.fillRect(0, 33, 320, 207, C_BG);
        drawNotConnectedPrompt();
        return;
    }
    if (clearBg) tft.fillRect(0, 33, 320, 207, C_BG);

    // Power button
    uint16_t pwrCol = uiState.on ? C_GREEN : C_RED;
    tft.fillRoundRect(8, 38, 84, 36, 5, pwrCol);
    tft.setTextDatum(MC_DATUM);
    tft.setTextColor(C_TEXT, pwrCol);
    tft.drawString(uiState.on ? "ON" : "OFF", 50, 56, 4);

    // Audio button (opens TAB_AUDIO)
    bool audioActive = uiState.audioReactive || uiState.audioSource != 0;
    uint16_t audioCol = audioActive ? C_ACCENT : C_CARD;
    tft.fillRoundRect(98, 38, 66, 36, 5, audioCol);
    tft.drawRoundRect(98, 38, 66, 36, 5, audioActive ? C_ACCENT : C_BORDER);
    tft.setTextColor(audioActive ? C_BG : C_TEXT, audioCol);
    tft.drawString("AUDIO", 131, 56, 2);

    // Pattern selector
    tft.fillRoundRect(170, 38, 142, 36, 5, C_CARD);
    tft.drawRoundRect(170, 38, 142, 36, 5, C_BORDER);
    tft.fillRoundRect(172, 40, 26, 32, 4, C_TAB_ACT);
    tft.fillRoundRect(284, 40, 26, 32, 4, C_TAB_ACT);
    tft.setTextColor(C_ACCENT, C_TAB_ACT);
    tft.drawString("<", 185, 56, 2);
    tft.drawString(">", 297, 56, 2);

    tft.setTextColor(C_TEXT, C_CARD);
    String patLabel = uiState.pattern;
    if (patLabel.length() > 11) patLabel = patLabel.substring(0, 10) + ".";
    tft.drawString(patLabel, 241, 56, 2);

    // 2/3 width sliders (w = 196)
    char buf[24];
    snprintf(buf, sizeof(buf), "%d%%", (int)roundf(uiState.intensity * 100.0f));
    drawSlider(8, 82, 196, 46, "INTENSITY", buf, uiState.intensity, C_ACCENT);

    snprintf(buf, sizeof(buf), "%.2fx", uiState.speed);
    drawSlider(8, 134, 196, 46, "SPEED", buf, (uiState.speed - 0.25f) / 3.75f, C_GREEN);

    snprintf(buf, sizeof(buf), "%d Hz", (int)roundf(uiState.freq));
    drawSlider(8, 186, 196, 46, "FREQ", buf, (uiState.freq - 10.0f) / 490.0f, C_AMBER);

    // 1/3 width waveform preview
    drawWaveformPanel();
}
