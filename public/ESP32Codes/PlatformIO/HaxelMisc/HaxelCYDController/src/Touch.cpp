#include "Theme.h"
#include "Controller.h"

bool Controller::hitRect(int px, int py, int x, int y, int w, int h) {
    return px >= x && px < (x + w) && py >= y && py < (y + h);
}

bool Controller::isPinUsedByOtherChannel(int8_t pin, int ignoreCh) {
    if (pin < 0) return false;
    for (int i = 0; i < 8; ++i) {
        if (i != ignoreCh && uiState.driverPins[i] == pin) return true;
    }
    return false;
}

int8_t Controller::stepAvailablePin(int8_t cur, int delta, int ignoreCh) {
    const int maxP = (uiState.maxPin >= 0 && uiState.maxPin < 64) ? uiState.maxPin : 21;
    const int total = maxP + 2; // -1 .. maxP
    int dir = (delta >= 0) ? 1 : -1;
    int steps = abs(delta);
    int pos = (int)cur;
    for (int s = 0; s < steps; ++s) {
        for (int tries = 0; tries < total; ++tries) {
            pos += dir;
            if (pos > maxP) pos = -1;
            if (pos < -1) pos = maxP;
            if (pos == -1) break;
            if (!uiState.pinUnavailable[pos] && !isPinUsedByOtherChannel((int8_t)pos, ignoreCh)) {
                break;
            }
        }
    }
    return (int8_t)pos;
}

void Controller::updateSliderFromTouch(int sliderId, int px, bool sendNow) {
    char buf[24];
    float norm = 0.0f;
    if (sliderId == 0) {
        norm = constrain((float)(px - 18) / 176.0f, 0.0f, 1.0f);
        uiState.intensity = norm;
        snprintf(buf, sizeof(buf), "%d%%", (int)roundf(norm * 100.0f));
        drawSlider(8, 82, 196, 46, "INTENSITY", buf, norm, C_ACCENT);
        drawWaveformPanel();
        pendingSliderVal = norm;
    } else if (sliderId == 1) {
        norm = constrain((float)(px - 18) / 176.0f, 0.0f, 1.0f);
        uiState.speed = 0.25f + norm * 3.75f;
        snprintf(buf, sizeof(buf), "%.2fx", uiState.speed);
        drawSlider(8, 134, 196, 46, "SPEED", buf, norm, C_GREEN);
        drawWaveformPanel();
        pendingSliderVal = uiState.speed;
    } else if (sliderId == 2) {
        norm = constrain((float)(px - 18) / 176.0f, 0.0f, 1.0f);
        uiState.freq = 10.0f + norm * 490.0f;
        snprintf(buf, sizeof(buf), "%d Hz", (int)roundf(uiState.freq));
        drawSlider(8, 186, 196, 46, "FREQ", buf, norm, C_AMBER);
        drawWaveformPanel();
        pendingSliderVal = uiState.freq;
    } else if (sliderId == 3) {
        norm = constrain((float)(px - 18) / 284.0f, 0.0f, 1.0f);
        uiState.audioGain = 0.1f + norm * 9.9f;
        snprintf(buf, sizeof(buf), "%.1fx", uiState.audioGain);
        drawSlider(8, 150, 304, 42, "GAIN", buf, norm, C_AMBER);
        pendingSliderVal = uiState.audioGain;
    } else if (sliderId >= 4 && sliderId <= 7) {
        lastChEditMs = millis();
        ChannelDetail& cd = uiState.chDetails[selectedChannel];
        cd.synced = false;
        if (sliderId == 4) {
            norm = constrain((float)(px - 18) / 128.0f, 0.0f, 1.0f);
            cd.intensity = norm;
            snprintf(buf, sizeof(buf), "%d%%", (int)roundf(norm * 100.0f));
            drawSlider(8, 68, 148, 54, "INTENS", buf, norm, C_ACCENT);
        } else if (sliderId == 5) {
            norm = constrain((float)(px - 174) / 128.0f, 0.0f, 1.0f);
            cd.speed = 0.25f + norm * 3.75f;
            snprintf(buf, sizeof(buf), "%.2fx", cd.speed);
            drawSlider(164, 68, 148, 54, "SPEED", buf, norm, C_GREEN);
        } else if (sliderId == 6) {
            norm = constrain((float)(px - 18) / 128.0f, 0.0f, 1.0f);
            cd.startupFloor = norm;
            snprintf(buf, sizeof(buf), "%d%%", (int)roundf(norm * 100.0f));
            drawSlider(8, 128, 148, 54, "FLOOR", buf, norm, C_AMBER);
        } else if (sliderId == 7) {
            norm = constrain((float)(px - 174) / 128.0f, 0.0f, 1.0f);
            cd.ceiling = norm;
            snprintf(buf, sizeof(buf), "%d%%", (int)roundf(norm * 100.0f));
            drawSlider(164, 128, 148, 54, "CEIL", buf, norm, C_RED);
        }
    }

    uint32_t now = millis();
    if (sendNow || (now - lastBleSliderSendMs >= 70)) {
        lastBleSliderSendMs = now;
        if (sliderId == 0) ble.sendFloatPatch("intensity", pendingSliderVal);
        else if (sliderId == 1) ble.sendFloatPatch("speed", pendingSliderVal);
        else if (sliderId == 2) ble.sendFloatPatch("freq", pendingSliderVal);
        else if (sliderId == 3) ble.sendFloatPatch("audioGain", pendingSliderVal);
        else if (sliderId >= 4 && sliderId <= 7) ble.sendChannelDetailPatch(selectedChannel, uiState.chDetails[selectedChannel]);
    }
}

void Controller::handleTap(int x, int y) {
    if (y < 33 && x < 300) {
        TabId next = (TabId)(x / 100);
        if (next != currentTab) {
            currentTab = next;
            drawCurrentTab(true);
        }
        return;
    }

    if (currentTab == TAB_UNITS) {
        if (hitRect(x, y, 222, 37, 90, 24)) {
            ble.startScan(4);
            drawCurrentTab(true);
            return;
        }
        int count = ble.unitCount();
        int showCount = count < 5 ? count : 5;
        for (int i = 0; i < showCount; ++i) {
            int ry = 67 + i * 34;
            if (hitRect(x, y, 8, ry, 304, 30)) {
                tft.fillRoundRect(60, 100, 200, 40, 6, C_TAB_ACT);
                tft.drawRoundRect(60, 100, 200, 40, 6, C_ACCENT);
                tft.setTextDatum(MC_DATUM);
                tft.setTextColor(C_TEXT, C_TAB_ACT);
                tft.drawString("Connecting...", 160, 120, 2);

                if (ble.connectToUnit(i)) {
                    audioConfigDirty = false;
                    pinsConfigDirty = false;
                    currentTab = TAB_CONTROL;
                }
                drawCurrentTab(true);
                return;
            }
        }
        return;
    }

    if (!ble.isConnected()) {
        if (hitRect(x, y, 85, 145, 150, 40)) {
            currentTab = TAB_UNITS;
            drawCurrentTab(true);
        }
        return;
    }

    if (currentTab == TAB_CONTROL) {
        if (hitRect(x, y, 8, 38, 84, 36)) {
            uiState.on = !uiState.on;
            ble.sendBoolPatch("on", uiState.on);
            drawControlTab(false);
        } else if (hitRect(x, y, 98, 38, 66, 36)) {
            currentTab = TAB_AUDIO;
            drawCurrentTab(true);
        } else if (hitRect(x, y, 170, 38, 32, 36)) {
            int idx = findPatternIndex(uiState.pattern);
            idx = (idx - 1 + kPatternCount) % kPatternCount;
            strncpy(uiState.pattern, kBuiltinPatterns[idx], sizeof(uiState.pattern) - 1);
            ble.sendStringPatch("pattern", uiState.pattern);
            drawControlTab(false);
        } else if (hitRect(x, y, 280, 38, 32, 36)) {
            int idx = findPatternIndex(uiState.pattern);
            idx = (idx + 1) % kPatternCount;
            strncpy(uiState.pattern, kBuiltinPatterns[idx], sizeof(uiState.pattern) - 1);
            ble.sendStringPatch("pattern", uiState.pattern);
            drawControlTab(false);
        } else if (hitRect(x, y, 8, 82, 196, 46)) {
            activeSlider = 0;
            updateSliderFromTouch(0, x, false);
        } else if (hitRect(x, y, 8, 134, 196, 46)) {
            activeSlider = 1;
            updateSliderFromTouch(1, x, false);
        } else if (hitRect(x, y, 8, 186, 196, 46)) {
            activeSlider = 2;
            updateSliderFromTouch(2, x, false);
        }
        return;
    }

    if (currentTab == TAB_AUDIO) {
        if (hitRect(x, y, 8, 37, 74, 26)) {
            currentTab = TAB_CONTROL;
            drawCurrentTab(true);
        } else if (hitRect(x, y, 198, 37, 114, 26)) {
            uiState.audioReactive = !uiState.audioReactive;
            ble.sendBoolPatch("audioReactive", uiState.audioReactive);
            drawAudioTab(false);
        } else if (y >= 68 && y < 96) {
            for (int i = 0; i < 3; ++i) {
                int sx = 8 + i * 103;
                if (hitRect(x, y, sx, 68, 98, 28)) {
                    uiState.audioSource = (uint8_t)i;
                    uiState.audioEnabled = (i != 0);
                    audioConfigDirty = true;
                    drawAudioTab(false);
                    return;
                }
            }
        } else if (y >= 101 && y < 146) {
            if (uiState.audioSource == 1) {
                if (x < 60) uiState.adcPin = stepAvailablePin(uiState.adcPin, -1);
                else if (x > 260) uiState.adcPin = stepAvailablePin(uiState.adcPin, 1);
                audioConfigDirty = true;
                drawAudioTab(false);
            } else if (uiState.audioSource == 2) {
                if (hitRect(x, y, 8, 101, 40, 44)) uiState.i2sBclk = stepAvailablePin(uiState.i2sBclk, -1);
                else if (hitRect(x, y, 66, 101, 40, 44)) uiState.i2sBclk = stepAvailablePin(uiState.i2sBclk, 1);
                else if (hitRect(x, y, 111, 101, 40, 44)) uiState.i2sWs = stepAvailablePin(uiState.i2sWs, -1);
                else if (hitRect(x, y, 169, 101, 40, 44)) uiState.i2sWs = stepAvailablePin(uiState.i2sWs, 1);
                else if (hitRect(x, y, 214, 101, 40, 44)) uiState.i2sSd = stepAvailablePin(uiState.i2sSd, -1);
                else if (hitRect(x, y, 272, 101, 40, 44)) uiState.i2sSd = stepAvailablePin(uiState.i2sSd, 1);
                audioConfigDirty = true;
                drawAudioTab(false);
            }
        } else if (hitRect(x, y, 8, 150, 304, 42)) {
            activeSlider = 3;
            updateSliderFromTouch(3, x, false);
        } else if (hitRect(x, y, 8, 197, 304, 35)) {
            ble.sendAudioConfig(uiState.audioEnabled, uiState.audioSource,
                                uiState.i2sBclk, uiState.i2sWs, uiState.i2sSd,
                                uiState.adcPin, uiState.audioGain);
            audioConfigDirty = false;
            delay(200);
            ble.disconnect();
            currentTab = TAB_UNITS;
            drawCurrentTab(true);
        }
        return;
    }

    if (currentTab == TAB_PINS) {
        if (y >= 38 && y < 76) {
            for (int i = 0; i < 8; ++i) {
                int cx = 8 + i * 38;
                if (hitRect(x, y, cx, 38, 34, 38)) {
                    selectedChannel = i;
                    drawPinsTab(false);
                    return;
                }
            }
        } else if (hitRect(x, y, 130, 91, 74, 26)) {
            currentTab = TAB_CH_SETTINGS;
            drawCurrentTab(true);
        } else if (hitRect(x, y, 210, 91, 92, 26)) {
            uiState.channels[selectedChannel] = !uiState.channels[selectedChannel];
            uiState.chDetails[selectedChannel].on = uiState.channels[selectedChannel];
            ble.sendChannelsPatch(uiState.channels, 8);
            drawPinsTab(false);
        } else if (hitRect(x, y, 18, 130, 44, 42)) {
            uiState.driverPins[selectedChannel] = stepAvailablePin(uiState.driverPins[selectedChannel], -5, selectedChannel);
            pinsConfigDirty = true;
            drawPinsTab(false);
        } else if (hitRect(x, y, 68, 130, 44, 42)) {
            uiState.driverPins[selectedChannel] = stepAvailablePin(uiState.driverPins[selectedChannel], -1, selectedChannel);
            pinsConfigDirty = true;
            drawPinsTab(false);
        } else if (hitRect(x, y, 208, 130, 44, 42)) {
            uiState.driverPins[selectedChannel] = stepAvailablePin(uiState.driverPins[selectedChannel], 1, selectedChannel);
            pinsConfigDirty = true;
            drawPinsTab(false);
        } else if (hitRect(x, y, 258, 130, 44, 42)) {
            uiState.driverPins[selectedChannel] = stepAvailablePin(uiState.driverPins[selectedChannel], 5, selectedChannel);
            pinsConfigDirty = true;
            drawPinsTab(false);
        } else if (hitRect(x, y, 8, 194, 200, 38)) {
            ble.sendDriverPinsConfig(uiState.driverPins, 8);
            pinsConfigDirty = false;
            delay(200);
            ble.disconnect();
            currentTab = TAB_UNITS;
            drawCurrentTab(true);
        } else if (hitRect(x, y, 216, 194, 96, 38)) {
            ble.disconnect();
            currentTab = TAB_UNITS;
            drawCurrentTab(true);
        }
        return;
    }

    if (currentTab == TAB_CH_SETTINGS) {
        ChannelDetail& cd = uiState.chDetails[selectedChannel];
        if (hitRect(x, y, 8, 37, 74, 26)) {
            currentTab = TAB_PINS;
            drawCurrentTab(true);
        } else if (hitRect(x, y, 194, 37, 118, 26)) {
            lastChEditMs = millis();
            cd.synced = !cd.synced;
            ble.sendChannelDetailPatch(selectedChannel, cd);
            drawChSettingsTab(false);
        } else if (hitRect(x, y, 8, 68, 148, 54)) {
            activeSlider = 4;
            updateSliderFromTouch(4, x, false);
        } else if (hitRect(x, y, 164, 68, 148, 54)) {
            activeSlider = 5;
            updateSliderFromTouch(5, x, false);
        } else if (hitRect(x, y, 8, 128, 148, 54)) {
            activeSlider = 6;
            updateSliderFromTouch(6, x, false);
        } else if (hitRect(x, y, 164, 128, 148, 54)) {
            activeSlider = 7;
            updateSliderFromTouch(7, x, false);
        } else if (hitRect(x, y, 12, 193, 44, 34)) {
            lastChEditMs = millis();
            // Cycle pattern override backwards ("" = Follow Master, then 0..kPatternCount-1)
            if (cd.patternOverride[0] == '\0') {
                strncpy(cd.patternOverride, kBuiltinPatterns[kPatternCount - 1], sizeof(cd.patternOverride) - 1);
            } else {
                int idx = findPatternIndex(cd.patternOverride);
                if (idx == 0) cd.patternOverride[0] = '\0';
                else strncpy(cd.patternOverride, kBuiltinPatterns[idx - 1], sizeof(cd.patternOverride) - 1);
            }
            cd.synced = false;
            ble.sendChannelDetailPatch(selectedChannel, cd);
            drawChSettingsTab(false);
        } else if (hitRect(x, y, 264, 193, 44, 34)) {
            lastChEditMs = millis();
            if (cd.patternOverride[0] == '\0') {
                strncpy(cd.patternOverride, kBuiltinPatterns[0], sizeof(cd.patternOverride) - 1);
            } else {
                int idx = findPatternIndex(cd.patternOverride);
                if (idx >= kPatternCount - 1) cd.patternOverride[0] = '\0';
                else strncpy(cd.patternOverride, kBuiltinPatterns[idx + 1], sizeof(cd.patternOverride) - 1);
            }
            cd.synced = false;
            ble.sendChannelDetailPatch(selectedChannel, cd);
            drawChSettingsTab(false);
        }
    }
}

void Controller::pollTouch() {
    if (touch.touched()) {
        TS_Point p = touch.getPoint();
        int x = constrain(map(p.x, 200, 3800, 0, 320), 0, 319);
        int y = constrain(map(p.y, 200, 3800, 0, 240), 0, 239);

        if (!wasTouched) {
            uint32_t now = millis();
            if (now - lastTapMs > 120) {
                lastTapMs = now;
                handleTap(x, y);
            }
            wasTouched = true;
        } else if (activeSlider != -1) {
            updateSliderFromTouch(activeSlider, x, false);
        }
    } else {
        if (wasTouched) {
            if (activeSlider != -1) {
                if (activeSlider == 0) ble.sendFloatPatch("intensity", uiState.intensity);
                else if (activeSlider == 1) ble.sendFloatPatch("speed", uiState.speed);
                else if (activeSlider == 2) ble.sendFloatPatch("freq", uiState.freq);
                else if (activeSlider == 3) ble.sendFloatPatch("audioGain", uiState.audioGain);
                else if (activeSlider >= 4 && activeSlider <= 7) {
                    ble.sendChannelDetailPatch(selectedChannel, uiState.chDetails[selectedChannel]);
                }
                activeSlider = -1;
            }
            wasTouched = false;
        }
    }
}
