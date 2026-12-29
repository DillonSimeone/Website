#pragma once
#include <Arduino.h>
#include <SPI.h>
#include <TFT_eSPI.h>
#include <XPT2046_Touchscreen.h>
#include <math.h>
#include "HaxelBleClient.h"

// --- Touch Screen Pins (CYD ESP32-2432S028R) ---
#define XPT2046_IRQ  36
#define XPT2046_MOSI 32
#define XPT2046_MISO 39
#define XPT2046_CLK  25
#define XPT2046_CS   33

enum TabId {
    TAB_UNITS = 0,
    TAB_CONTROL = 1,
    TAB_PINS = 2,
    TAB_AUDIO = 3,
    TAB_CH_SETTINGS = 4
};

class Controller {
public:
    void begin();
    void refresh();
    void pollTouch();

private:
    SPIClass touchSPI{VSPI};
    XPT2046_Touchscreen touch{XPT2046_CS, XPT2046_IRQ};
    TFT_eSPI tft;
    HaxelBleClient ble;

    static const char* const kBuiltinPatterns[25];
    static constexpr int kPatternCount = sizeof(kBuiltinPatterns) / sizeof(kBuiltinPatterns[0]);

    // --- UI State ---
    TabId currentTab = TAB_UNITS;
    HaxelState uiState;
    int selectedChannel = 0; // 0..7 for TAB_PINS / TAB_CH_SETTINGS
    bool audioConfigDirty = false;
    bool pinsConfigDirty = false;

    // Touch tracking
    bool wasTouched = false;
    // 0=intensity, 1=speed, 2=freq, 3=gain, 4=chInt, 5=chSpd, 6=chFlr, 7=chCeil
    int activeSlider = -1;
    uint32_t lastTapMs = 0;
    uint32_t lastBleSliderSendMs = 0;
    uint32_t lastChEditMs = 0;
    float pendingSliderVal = 0.0f;

    bool stateEquals(const HaxelState& a, const HaxelState& b);
    int findPatternIndex(const char* name);
    bool hitRect(int px, int py, int x, int y, int w, int h);
    bool isPinUsedByOtherChannel(int8_t pin, int ignoreCh);
    int8_t stepAvailablePin(int8_t cur, int delta, int ignoreCh = -1);
    void formatPin(int8_t pin, char* out, size_t len);
    void drawStatusDot();
    void drawTabBar();
    void drawSlider(int x, int y, int w, int h, const char* label, const char* valStr, float norm, uint16_t fillCol);
    float samplePatternPreview(const char* pat, float phase01);
    void drawWaveformPanel();
    void drawNotConnectedPrompt();
    void drawUnitsTab(bool clearBg = true);
    void drawControlTab(bool clearBg = true);
    void drawPinStepper(int x, int y, int w, int h, const char* label, int8_t pin);
    void drawAudioTab(bool clearBg = true);
    void drawPinsTab(bool clearBg = true);
    void drawChSettingsTab(bool clearBg = true);
    void drawCurrentTab(bool clearBg = true);
    void updateSliderFromTouch(int sliderId, int px, bool sendNow);
    void handleTap(int x, int y);
};
