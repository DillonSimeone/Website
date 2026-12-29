#pragma once
#include "DeviceSettings.h"
static Settings g_stagedSettings;

// ─── Globals ─────────────────────────────────────────────────────────────────
AsyncWebServer  server(80);
AsyncWebSocket  ws("/ws");
static AsyncUDP        g_dnsUdp;
static IPAddress       g_apIp(192, 168, 4, 1);
static bool            g_dnsStarted = false;
static bool            g_apMode = false;
static constexpr int   MAX_PIXELS = boardContract::countMax;
static CRGB            leds[MAX_PIXELS];
static volatile int    g_clearTailTo = 0; // Previous pixelCount when shrinking live
volatile float  g_fps = 0.0f;
String          g_currentName = "Untitled";
String          g_currentSource;
String          g_lastError;
String          g_audioError;

// Audio Gate runtime state. Attack ~2s, release ~3.5s, held 400ms below the floor.
static volatile bool  g_gateActive   = false;
static volatile float g_gateLinear   = 0.0f; // 0.0 .. 1.0 linear progress
static volatile float g_gateEnvelope = 0.0f; // Perceptual envelope (smootherstep + gamma)
static uint32_t       g_gateQuietSince  = 0;
static bool           g_gateQuietTiming = false;
static volatile bool  g_settingsDirty = false;
static volatile unsigned long g_settingsChangedAtMs = 0;
static volatile bool  g_activeDirty   = false;
static volatile unsigned long g_activeChangedAtMs   = 0;
static volatile bool  g_pendingReboot = false;
static volatile bool  g_stagedReboot  = false;
static uint32_t       g_rebootAtMs    = 0;
static volatile bool  g_otaInProgress = false;
static volatile uint32_t g_otaLastActivityMs = 0;
static volatile bool     g_otaUploadSeen     = false;
static volatile bool     g_otaUploadFinished = false;
static AsyncWebServerRequest* g_otaOwner     = nullptr;
static volatile bool  g_forceSensorPush   = false;
static volatile bool  g_broadcastStatus   = false;
static volatile bool  g_broadcastPatterns = false;

static void scheduleReboot(uint32_t delayMs = 200) {
    g_rebootAtMs    = millis() + delayMs;
    g_pendingReboot = true;
}

static void getDeviceMacSuffix(uint8_t& b4, uint8_t& b5) {
    uint64_t efuse = ESP.getEfuseMac();
    b4 = (uint8_t)((efuse >> 32) & 0xFF);
    b5 = (uint8_t)((efuse >> 40) & 0xFF);
}

#include "Showcase.h"
static constexpr int kShowcaseCount = sizeof(kShowcasePatterns) / sizeof(kShowcasePatterns[0]);
#include "PatternTune.h"
static int bootPattern = 0;
static std::vector<int> playlist;
static int durationSec[kShowcaseCount] = {};
static int                  g_showcaseIdx  = 0;
static int cycleIntervalMs() {
    int seconds = durationSec[g_showcaseIdx];
    return (seconds ? seconds : settings.cycleSeconds) * 1000;
}
static volatile unsigned long g_lastCycleMs  = 0;
static volatile uint32_t    g_cycleCount   = 0;

static int findShowcaseIndexByName(const String& name) {
    for (int i = 0; i < kShowcaseCount; i++) {
        if (name == kShowcasePatterns[i].name) return i;
    }
    return -1;
}

static SemaphoreHandle_t g_progMu   = nullptr;
static SemaphoreHandle_t g_rmtAdcMu = nullptr;
static SemaphoreHandle_t g_stateMu  = nullptr;
static SemaphoreHandle_t g_fsMu     = nullptr;
static SemaphoreHandle_t g_wsMu     = nullptr;

static void beginOtaDrain() {
    g_otaLastActivityMs = millis();
    g_otaInProgress = true;
    const TickType_t waitTicks = pdMS_TO_TICKS(200);
    if (g_progMu   && xSemaphoreTake(g_progMu,   waitTicks) == pdTRUE) xSemaphoreGive(g_progMu);
    if (g_fsMu     && xSemaphoreTake(g_fsMu,     waitTicks) == pdTRUE) xSemaphoreGive(g_fsMu);
    if (g_rmtAdcMu && xSemaphoreTake(g_rmtAdcMu, waitTicks) == pdTRUE) xSemaphoreGive(g_rmtAdcMu);
}
