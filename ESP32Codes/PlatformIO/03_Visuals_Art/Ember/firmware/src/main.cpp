// Ember — ESP32-C3 firmware
// Stack-based bytecode VM, atomic program swap, FreeRTOS task isolation.
// See ARCHITECTURE.md for the design rationale.

#include <Arduino.h>
#include <WiFi.h>
#include <AsyncUDP.h>
#include <ESPAsyncWebServer.h>
#include <AsyncWebSocket.h>
#include <ESPmDNS.h>
#include <ArduinoOTA.h>
#include <Update.h>
#include <LittleFS.h>
#include <Preferences.h>
#include <ArduinoJson.h>
#include <FastLED.h>
#include <arduinoFFT.h>
#ifdef EMBER_C6
#include <driver/i2s_std.h>
#include <driver/gpio.h>
#include <esp32-hal-rmt.h>
#include <esp_rom_gpio.h>
#include <soc/gpio_reg.h>
#else
#include <driver/adc.h>
#include <driver/i2s.h>
#include <driver/rmt.h>
#endif
#include <atomic>
#include <vector>
#include <cstring>
#include <cmath>
#include <esp_wifi.h>

// ─── Settings ────────────────────────────────────────────────────────────────
//
// MicSource values:
//   0 = off (no audio, saves CPU)
//   1 = INMP441 (I2S, digital, 24-bit MEMS)
//   2 = MAX4466 (analog, ADC1 channel, GPIO 0–4 only on ESP32-C3)
//
static bool validPin(int p) {
#ifdef EMBER_C6
    return (p >= 1 && p <= 7) || (p >= 14 && p <= 23) || p == 8 || p == 9;
#else
    return p >= 0 && p <= 10;
#endif
}

struct Settings {
    int mirrorA = -1, mirrorB = -1, micSel = -1;
    int   pixelPin    = 5;
#ifdef EMBER_AUDIO
    int   pixelCount  = 100;
#else
    int   pixelCount  = 30;
#endif
    int cpuMHz=160, statsMs=1000;
    int   brightness  = 255;
#ifdef EMBER_AUDIO
    char  hostname[32] = "";
#else
    char  hostname[32] = "ember";
#endif
    char  wifiSSID[64] = "";
    char  wifiPass[64] = "";
    char  apSSID[64]   = "";

    // Audio
#ifdef EMBER_AUDIO
    int   micSource   = 2;          // Default MAX4466 on audio build
#else
    int   micSource   = 0;          // 0=off, 1=INMP441, 2=MAX4466
#endif
    int   micBCLK     = 6;          // INMP441 SCK
    int   micWS       = 7;          // INMP441 WS  (LRCK)
    int   micData     = 2;          // INMP441 SD (avoid collision with LED GPIO 5)
    int   micADCPin   = 3;          // MAX4466 OUT → ADC1_CHx (must be GPIO 0-4)
    int   micGndPin   = 4;          // Soft ground for MAX4466 (driven LOW when >= 0)
    int ringSpeed = 47;
    int speedBoost = 180;
    int ringWidth = 100;
    int ringGap = 720;
    int ringFade = 35;
    int ringRange = 6000;
    int rippleThreshold = 1250;
    bool volumeBrightness = true;
    float micGain     = 1.5f;       // Output multiplier on level/bands/MAD
    float micSmoothing= 0.6f;       // EMA factor (0=no smoothing, 0.95=very smooth)

    // Audio Gate & Ambient Showcase
#ifdef EMBER_AUDIO
    bool  audioGateEnabled = true;
    int   gateThreshold    = 2500;  // Trigger threshold X in MAD units (200..30000)
#else
    bool  audioGateEnabled = false;
    int   gateThreshold    = 2500;
#endif
    bool  autoCycle        = true;  // Curated ambient showcase cycling
    bool wifiEnabled = true, portalEnabled = true, captive = true;
    bool localControl = false;
    bool powerCap = true;
    int   cycleSeconds     = 5;     // Configurable showcase interval
} settings;
static Settings g_stagedSettings;

// ─── Globals ─────────────────────────────────────────────────────────────────
AsyncWebServer  server(80);
AsyncWebSocket  ws("/ws");
static AsyncUDP        g_dnsUdp;
static IPAddress       g_apIp(192, 168, 4, 1);
static bool            g_dnsStarted = false;
static bool            g_apMode = false;
static constexpr int   MAX_PIXELS = 1200;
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
    if (g_progMu)   { xSemaphoreTake(g_progMu,   portMAX_DELAY); xSemaphoreGive(g_progMu); }
    if (g_fsMu)     { xSemaphoreTake(g_fsMu,     portMAX_DELAY); xSemaphoreGive(g_fsMu); }
    if (g_rmtAdcMu) { xSemaphoreTake(g_rmtAdcMu, portMAX_DELAY); xSemaphoreGive(g_rmtAdcMu); }
}

// ─── Bytecode VM ─────────────────────────────────────────────────────────────
//
// One float stack, one variable slot table, one constant pool. Compile once,
// execute per pixel. Variable names are resolved to slot indices at compile
// time; the hot loop never sees a string.
//

namespace vm {

constexpr uint8_t MAX_VARS      = 32;
constexpr uint8_t MAX_CONSTS    = 255;
constexpr uint8_t STACK_DEPTH   = 64;

// Reserved variable slots (compiler always allocates these first).
enum : uint8_t {
    VAR_I = 0, VAR_INDEX,
    VAR_N, VAR_PIXELCOUNT,
    VAR_T, VAR_TIME,
    VAR_PI, VAR_TAU,
    VAR_MOTION,
    VAR_GATE, VAR_FADE,
    VAR_RESERVED_END
};

enum Op : uint8_t {
    OP_HALT = 0,
    OP_PUSH_CONST,      // u8 idx
    OP_PUSH_VAR,        // u8 slot
    OP_STORE_VAR,       // u8 slot
    OP_ADD, OP_SUB, OP_MUL, OP_DIV, OP_MOD, OP_NEG,
    OP_LT, OP_GT, OP_LE, OP_GE, OP_EQ, OP_NE,
    OP_JMP,             // i16 rel offset
    OP_JMP_FALSE,       // i16 rel offset
    OP_CALL,            // u8 fn, u8 argc
    OP_HSV,             // pops h,s,v
    OP_RGB,             // pops r,g,b
    OP_DROP,
};

// Function ids — must stay in sync with kFnTable below.
enum Fn : uint8_t {
    FN_SIN, FN_COS, FN_TAN,
    FN_ABS, FN_SQRT, FN_POW,
    FN_FLOOR, FN_CEIL, FN_ROUND, FN_FRAC,
    FN_MIN, FN_MAX, FN_CLAMP, FN_MIX, FN_STEP, FN_SMOOTHSTEP,
    FN_WAVE, FN_TRIANGLE, FN_SQUARE, FN_TIME,
    FN_PERLIN1D, FN_PERLIN2D,
    FN_RANDOM, FN_HASH,
    FN_HSV, FN_RGB,
    // Audio
    FN_VU, FN_PEAK, FN_PITCH, FN_BEAT, FN_BAND,
    FN_BASS, FN_MID, FN_TREBLE,
    FN_MOTION,
    FN_GATE, FN_FADE, FN_MAD,
    FN__COUNT
};

struct FnEntry {
    const char* name;
    uint8_t     id;
    uint8_t     minArgs;
    uint8_t     maxArgs; // 0xFF for variadic-pad
};

// Function table — order does not matter; lookup is linear at compile time only.
static const FnEntry kFnTable[] = {
    {"sin",        FN_SIN,        1, 1},
    {"cos",        FN_COS,        1, 1},
    {"tan",        FN_TAN,        1, 1},
    {"abs",        FN_ABS,        1, 1},
    {"sqrt",       FN_SQRT,       1, 1},
    {"pow",        FN_POW,        2, 2},
    {"floor",      FN_FLOOR,      1, 1},
    {"ceil",       FN_CEIL,       1, 1},
    {"round",      FN_ROUND,      1, 1},
    {"frac",       FN_FRAC,       1, 1},
    {"min",        FN_MIN,        2, 2},
    {"max",        FN_MAX,        2, 2},
    {"clamp",      FN_CLAMP,      3, 3},
    {"mix",        FN_MIX,        3, 3},
    {"lerp",       FN_MIX,        3, 3},
    {"step",       FN_STEP,       2, 2},
    {"smoothstep", FN_SMOOTHSTEP, 3, 3},
    {"wave",       FN_WAVE,       1, 1},
    {"triangle",   FN_TRIANGLE,   1, 1},
    {"square",     FN_SQUARE,     1, 2},
    {"time",       FN_TIME,       1, 1},
    {"perlin1D",   FN_PERLIN1D,   1, 1},
    {"perlin1d",   FN_PERLIN1D,   1, 1},
    {"perlin2D",   FN_PERLIN2D,   2, 2},
    {"perlin2d",   FN_PERLIN2D,   2, 2},
    {"noise",      FN_PERLIN1D,   1, 1},
    {"noise2",     FN_PERLIN2D,   2, 2},
    {"random",     FN_RANDOM,     0, 0},
    {"hash",       FN_HASH,       1, 1},
    {"hsv",        FN_HSV,        3, 3},
    {"rgb",        FN_RGB,        3, 3},
    {"bass",       FN_BASS,       0, 0},
    {"mid",        FN_MID,        0, 0},
    {"treble",     FN_TREBLE,     0, 0},
    {"motion",     FN_MOTION,     0, 0},
    {"gate",       FN_GATE,       0, 0},
    {"fade",       FN_FADE,       0, 0},
    {"mad",        FN_MAD,        0, 0},
    {"vu",         FN_VU,         0, 0},   // overall RMS level
    {"peak",       FN_PEAK,       0, 0},   // peak level with slow decay
    {"pitch",      FN_PITCH,      0, 0},   // dominant freq normalized (0=low, 1=high)
    {"beat",       FN_BEAT,       0, 0},   // 1 on beat, decays toward 0
    {"band",       FN_BAND,       1, 1},   // band(n), n=0..7 (low..high)
};

struct Program {
    int preset=-1;
    bool sun=false, reactive=false;
    bool cymatic = false;
    std::vector<uint8_t> code;
    std::vector<float>   consts;
    std::vector<String>  varNames;   // slot -> name (for debugging only)
    uint8_t              numVars = VAR_RESERVED_END;
};

// ─── Lexer ───────────────────────────────────────────────────────────────────
enum TokType : uint8_t {
    TK_EOF, TK_NUM, TK_IDENT,
    TK_PLUS, TK_MINUS, TK_STAR, TK_SLASH, TK_PERCENT,
    TK_LPAREN, TK_RPAREN, TK_LBRACE, TK_RBRACE, TK_COMMA, TK_SEMI, TK_ASSIGN,
    TK_LT, TK_GT, TK_LE, TK_GE, TK_EQ, TK_NE,
    TK_QMARK, TK_COLON,
    TK_ERR,
};

struct Tok {
    TokType type;
    float   num;
    uint16_t identStart; // index into source, length follows
    uint8_t  identLen;
};

class Lexer {
public:
    const char* src;
    uint16_t    len;
    uint16_t    pos = 0;

    Lexer(const String& s) : src(s.c_str()), len(s.length()) {}

    bool eof() const { return pos >= len; }
    char peek(int off = 0) const { return (pos + off < len) ? src[pos + off] : '\0'; }
    char get() { return pos < len ? src[pos++] : '\0'; }

    Tok next() {
        // Skip whitespace and comments.
        for (;;) {
            while (pos < len && (src[pos] == ' ' || src[pos] == '\t' ||
                                 src[pos] == '\r' || src[pos] == '\n')) pos++;
            if (pos + 1 < len && src[pos] == '/' && src[pos+1] == '/') {
                while (pos < len && src[pos] != '\n') pos++;
                continue;
            }
            if (pos + 1 < len && src[pos] == '/' && src[pos+1] == '*') {
                pos += 2;
                while (pos + 1 < len && !(src[pos] == '*' && src[pos+1] == '/')) pos++;
                pos = (pos + 2 <= len) ? pos + 2 : len;
                continue;
            }
            break;
        }

        if (pos >= len) return {TK_EOF, 0, 0, 0};

        char c = src[pos];

        if (isdigit((unsigned char)c) || (c == '.' && pos + 1 < len && isdigit((unsigned char)src[pos+1]))) {
            uint16_t start = pos;
            while (pos < len && (isdigit((unsigned char)src[pos]) || src[pos] == '.')) pos++;
            char buf[24];
            uint8_t n = std::min<uint16_t>(pos - start, 23);
            memcpy(buf, src + start, n);
            buf[n] = 0;
            return {TK_NUM, (float)atof(buf), 0, 0};
        }

        if (isalpha((unsigned char)c) || c == '_') {
            uint16_t start = pos;
            while (pos < len && (isalnum((unsigned char)src[pos]) || src[pos] == '_')) pos++;
            uint16_t rawLen = pos - start;
            uint8_t n = (rawLen > 31) ? 31 : (uint8_t)rawLen;
            return {TK_IDENT, 0, start, n};
        }

        pos++;
        switch (c) {
            case '+': return {TK_PLUS, 0, 0, 0};
            case '-': return {TK_MINUS, 0, 0, 0};
            case '*': return {TK_STAR, 0, 0, 0};
            case '/': return {TK_SLASH, 0, 0, 0};
            case '%': return {TK_PERCENT, 0, 0, 0};
            case '(': return {TK_LPAREN, 0, 0, 0};
            case ')': return {TK_RPAREN, 0, 0, 0};
            case '{': return {TK_LBRACE, 0, 0, 0};
            case '}': return {TK_RBRACE, 0, 0, 0};
            case ',': return {TK_COMMA, 0, 0, 0};
            case ';': return {TK_SEMI, 0, 0, 0};
            case '?': return {TK_QMARK, 0, 0, 0};
            case ':': return {TK_COLON, 0, 0, 0};
            case '<':
                if (peek() == '=') { pos++; return {TK_LE, 0, 0, 0}; }
                return {TK_LT, 0, 0, 0};
            case '>':
                if (peek() == '=') { pos++; return {TK_GE, 0, 0, 0}; }
                return {TK_GT, 0, 0, 0};
            case '=':
                if (peek() == '=') { pos++; return {TK_EQ, 0, 0, 0}; }
                return {TK_ASSIGN, 0, 0, 0};
            case '!':
                if (peek() == '=') { pos++; return {TK_NE, 0, 0, 0}; }
                return {TK_ERR, 0, 0, 0};
        }
        return {TK_ERR, 0, 0, 0};
    }
};

// ─── Compiler ────────────────────────────────────────────────────────────────
class Compiler {
public:
    String  source;
    Lexer   lex;
    Tok     cur;
    Program prog;
    String  err;
    bool    failed = false;
    uint8_t depth  = 0;
    static constexpr uint8_t MAX_DEPTH = 32;

    struct DepthGuard {
        Compiler& c;
        bool ok;
        DepthGuard(Compiler& comp) : c(comp), ok(comp.depth < MAX_DEPTH) {
            if (ok) c.depth++;
            else c.fail("expression too deep");
        }
        ~DepthGuard() { if (ok && c.depth > 0) c.depth--; }
    };

    // Note: `source` must be initialised before `lex`; Lexer borrows
    // source.c_str() and we want it to point into our owned copy.
    Compiler(const String& s) : source(s), lex(source) {
        prog.varNames.resize(VAR_RESERVED_END);
        prog.varNames[VAR_I]          = "i";
        prog.varNames[VAR_INDEX]      = "index";
        prog.varNames[VAR_N]          = "n";
        prog.varNames[VAR_PIXELCOUNT] = "pixelCount";
        prog.varNames[VAR_T]          = "t";
        prog.varNames[VAR_TIME]       = "time";
        prog.varNames[VAR_PI]         = "PI";
        prog.varNames[VAR_TAU]        = "TAU";
        prog.varNames[VAR_MOTION]     = "motion";
        prog.varNames[VAR_GATE]       = "gate";
        prog.varNames[VAR_FADE]       = "fade";
    }

    void fail(const String& m) {
        if (!failed) { failed = true; err = m; }
    }

    void advance() { cur = lex.next(); }

    String identText(const Tok& t) {
        char buf[33];
        memcpy(buf, lex.src + t.identStart, t.identLen);
        buf[t.identLen] = 0;
        return String(buf);
    }

    uint8_t addConst(float f) {
        // De-duplicate to save space.
        for (size_t i = 0; i < prog.consts.size(); i++) {
            if (prog.consts[i] == f) return (uint8_t)i;
        }
        if (prog.consts.size() >= MAX_CONSTS) {
            fail("too many constants");
            return 0;
        }
        prog.consts.push_back(f);
        return (uint8_t)(prog.consts.size() - 1);
    }

    uint8_t getOrAddVar(const String& name) {
        for (size_t i = 0; i < prog.varNames.size(); i++) {
            if (prog.varNames[i] == name) return (uint8_t)i;
        }
        if (prog.numVars >= MAX_VARS) {
            fail("too many variables");
            return 0;
        }
        prog.varNames.push_back(name);
        return prog.numVars++;
    }

    int findVar(const String& name) {
        for (size_t i = 0; i < prog.varNames.size(); i++) {
            if (prog.varNames[i] == name) return (int)i;
        }
        return -1;
    }

    int findFn(const String& name) {
        for (auto& e : kFnTable) {
            if (name == e.name) return (int)(&e - kFnTable);
        }
        return -1;
    }

    void emit(uint8_t b) { prog.code.push_back(b); }
    void emit2(uint8_t a, uint8_t b) { prog.code.push_back(a); prog.code.push_back(b); }
    size_t emitJump(uint8_t op) {
        prog.code.push_back(op);
        size_t p = prog.code.size();
        prog.code.push_back(0); prog.code.push_back(0);
        return p;
    }
    void patchJump(size_t p) {
        int32_t rel = (int32_t)prog.code.size() - (int32_t)(p + 2);
        if (rel < INT16_MIN || rel > INT16_MAX) { fail("jump too far"); return; }
        prog.code[p]   = (uint8_t)(rel & 0xFF);
        prog.code[p+1] = (uint8_t)((rel >> 8) & 0xFF);
    }

    bool isKeyword(const char* kw) {
        return cur.type == TK_IDENT && identText(cur) == kw;
    }

    // ── Pratt-ish recursive descent producing bytecode directly ─────────────
    void parseTernary() {
        DepthGuard dg(*this);
        if (!dg.ok || failed) return;
        parseComparison();
        if (cur.type == TK_QMARK) {
            advance();
            size_t jFalse = emitJump(OP_JMP_FALSE);
            parseTernary();
            if (cur.type != TK_COLON) { fail("expected ':'"); return; }
            advance();
            size_t jEnd = emitJump(OP_JMP);
            patchJump(jFalse);
            parseTernary();
            patchJump(jEnd);
        }
    }

    void parseComparison() {
        parseAdd();
        while (!failed && (cur.type == TK_LT || cur.type == TK_GT || cur.type == TK_LE ||
               cur.type == TK_GE || cur.type == TK_EQ || cur.type == TK_NE)) {
            TokType op = cur.type;
            advance();
            parseAdd();
            switch (op) {
                case TK_LT: emit(OP_LT); break;
                case TK_GT: emit(OP_GT); break;
                case TK_LE: emit(OP_LE); break;
                case TK_GE: emit(OP_GE); break;
                case TK_EQ: emit(OP_EQ); break;
                case TK_NE: emit(OP_NE); break;
                default: break;
            }
        }
    }

    void parseAdd() {
        parseMul();
        while (!failed && (cur.type == TK_PLUS || cur.type == TK_MINUS)) {
            TokType op = cur.type;
            advance();
            parseMul();
            emit(op == TK_PLUS ? OP_ADD : OP_SUB);
        }
    }

    void parseMul() {
        parseUnary();
        while (!failed && (cur.type == TK_STAR || cur.type == TK_SLASH || cur.type == TK_PERCENT)) {
            TokType op = cur.type;
            advance();
            parseUnary();
            emit(op == TK_STAR ? OP_MUL : op == TK_SLASH ? OP_DIV : OP_MOD);
        }
    }

    void parseUnary() {
        DepthGuard dg(*this);
        if (!dg.ok || failed) return;
        if (cur.type == TK_MINUS) {
            advance();
            parseUnary();
            emit(OP_NEG);
            return;
        }
        if (cur.type == TK_PLUS) { advance(); parseUnary(); return; }
        parsePrimary();
    }

    void parsePrimary() {
        DepthGuard dg(*this);
        if (!dg.ok || failed) return;
        if (cur.type == TK_NUM) {
            emit2(OP_PUSH_CONST, addConst(cur.num));
            advance();
            return;
        }
        if (cur.type == TK_LPAREN) {
            advance();
            parseTernary();
            if (cur.type != TK_RPAREN) { fail("expected ')'"); return; }
            advance();
            return;
        }
        if (cur.type == TK_IDENT) {
            String name = identText(cur);
            advance();
            if (cur.type == TK_LPAREN) {
                // Function call.
                advance();
                int fi = findFn(name);
                if (fi < 0) { fail("unknown function: " + name); return; }
                uint8_t argc = 0;
                if (cur.type != TK_RPAREN) {
                    for (;;) {
                        if (argc >= 16) { fail(name + " too many args"); return; }
                        parseTernary();
                        if (failed) return;
                        argc++;
                        if (cur.type != TK_COMMA) break;
                        advance();
                    }
                }
                if (cur.type != TK_RPAREN) { fail("expected ')'"); return; }
                advance();
                const FnEntry& fe = kFnTable[fi];
                if (fe.id == FN_SQUARE && argc == 1) {
                    // Default duty cycle = 0.5 when square(v) is called with 1 arg.
                    emit2(OP_PUSH_CONST, addConst(0.5f));
                    argc++;
                }
                if (argc < fe.minArgs) {
                    fail(name + " needs " + fe.minArgs + " args");
                    return;
                }
                if (argc > fe.maxArgs && fe.maxArgs != 0xFF) {
                    fail(name + " too many args"); return;
                }
                // hsv/rgb get dedicated opcodes (they're sinks, not returns).
                if (fe.id == FN_HSV) { emit(OP_HSV); emit2(OP_PUSH_CONST, addConst(0)); return; }
                if (fe.id == FN_RGB) { emit(OP_RGB); emit2(OP_PUSH_CONST, addConst(0)); return; }
                emit(OP_CALL); emit(fe.id); emit(argc);
                return;
            }
            // Variable reference.
            int slot = findVar(name);
            if (slot < 0) {
                // Implicit declaration as 0 — read-before-write returns 0.
                slot = getOrAddVar(name);
            }
            emit2(OP_PUSH_VAR, (uint8_t)slot);
            return;
        }
        fail("unexpected token");
    }

    void parseIfStatement() {
        advance(); // 'if'
        if (cur.type != TK_LPAREN) { fail("expected '(' after if"); return; }
        advance();
        parseTernary();
        if (cur.type != TK_RPAREN) { fail("expected ')'"); return; }
        advance();

        size_t jFalse = emitJump(OP_JMP_FALSE);
        parseStatement();
        while (cur.type == TK_SEMI) advance();
        if (isKeyword("else")) {
            advance();
            size_t jEnd = emitJump(OP_JMP);
            patchJump(jFalse);
            parseStatement();
            patchJump(jEnd);
        } else {
            patchJump(jFalse);
        }
    }

    void parseStatement() {
        DepthGuard dg(*this);
        if (!dg.ok || failed) return;
        if (cur.type == TK_SEMI) { advance(); return; }
        if (cur.type == TK_EOF) return;
        if (cur.type == TK_RBRACE) { fail("unexpected '}'"); return; }

        if (cur.type == TK_LBRACE) {
            advance();
            while (cur.type != TK_RBRACE && cur.type != TK_EOF && !failed) {
                parseStatement();
            }
            if (cur.type != TK_RBRACE) { fail("expected '}'"); return; }
            advance();
            while (cur.type == TK_SEMI) advance();
            return;
        }

        if (isKeyword("if")) {
            parseIfStatement();
            return;
        }

        // Look ahead for assignment: IDENT '='
        if (cur.type == TK_IDENT) {
            // We need a one-token lookahead. Save lexer state.
            uint16_t savedPos = lex.pos;
            Tok      savedCur = cur;
            Tok      ahead    = lex.next();
            if (ahead.type == TK_ASSIGN) {
                String name = identText(savedCur);
                uint8_t slot = getOrAddVar(name);
                // lex.pos is already past '='; cur is stale → load RHS first token.
                advance();
                parseTernary();
                emit2(OP_STORE_VAR, slot);
                if (cur.type == TK_SEMI) advance();
                return;
            }
            // Not assignment — restore.
            lex.pos = savedPos;
            cur     = savedCur;
        }

        parseTernary();
        emit(OP_DROP);
        if (cur.type == TK_SEMI) advance();
    }

    bool compile() {
        advance();
        while (cur.type != TK_EOF && !failed) {
            parseStatement();
        }
        emit(OP_HALT);
        return !failed;
    }
};

// ─── Runtime ─────────────────────────────────────────────────────────────────
struct RunResult {
    bool   useRGB;
    float  h, s, v;   // when !useRGB
    float  r, g, b;   // when useRGB
};

static inline float fastSin01(float v) {
    // Wrap into [0, 1) first so |v| >= 32768 never saturates int32_t on RISC-V.
    v -= floorf(v);
    uint16_t u = (uint16_t)(v * 65536.0f);
    return sin16(u) * (1.0f / 32768.0f);
}

static inline float perlin1D_f(float x) {
    // inoise8 maps uint16_t -> 0..255.
    uint16_t u = (uint16_t)((int32_t)(x * 256.0f) & 0xFFFF);
    return inoise8(u) * (1.0f / 255.0f);
}

static inline float perlin2D_f(float x, float y) {
    uint16_t ux = (uint16_t)((int32_t)(x * 256.0f) & 0xFFFF);
    uint16_t uy = (uint16_t)((int32_t)(y * 256.0f) & 0xFFFF);
    return inoise8(ux, uy) * (1.0f / 255.0f);
}

// Forward: set by exec() at the top of each pixel so FN_TIME can read t
// without having to thread the variable table through callFn.
static float g_runT;

// Forwards into the audio module. Each is a cheap read of a published value
// updated by the AudioTask. They return 0 when the mic is off.
} // namespace vm
namespace audio {
    float vu();
    float peak();
    float pitch();
    float beat();
    float mad();
    float band(int n);   // n clamped to 0..7
}
namespace vm {

static inline float callFn(uint8_t id, float* a, uint8_t argc) {
    switch (id) {
        case FN_SIN:        return sinf(a[0]);
        case FN_COS:        return cosf(a[0]);
        case FN_TAN:        return tanf(a[0]);
        case FN_ABS:        return fabsf(a[0]);
        case FN_SQRT:       return sqrtf(fabsf(a[0]));
        case FN_POW:        return powf(a[0], a[1]);
        case FN_FLOOR:      return floorf(a[0]);
        case FN_CEIL:       return ceilf(a[0]);
        case FN_ROUND:      return roundf(a[0]);
        case FN_FRAC:       return a[0] - floorf(a[0]);
        case FN_MIN:        return a[0] < a[1] ? a[0] : a[1];
        case FN_MAX:        return a[0] > a[1] ? a[0] : a[1];
        case FN_CLAMP: {
            float x = a[0], lo = a[1], hi = a[2];
            return x < lo ? lo : (x > hi ? hi : x);
        }
        case FN_MIX:        return a[0] + (a[1] - a[0]) * a[2];
        case FN_STEP:       return a[1] < a[0] ? 0.0f : 1.0f;
        case FN_SMOOTHSTEP: {
            float denom = a[1] - a[0];
            if (fabsf(denom) < 1e-9f) return a[2] >= a[0] ? 1.0f : 0.0f;
            float t = (a[2] - a[0]) / denom;
            if (t < 0) t = 0; else if (t > 1) t = 1;
            return t * t * (3.0f - 2.0f * t);
        }
        case FN_WAVE: {
            float w = (fastSin01(a[0]) + 1.0f) * 0.5f;
            return w < 0.0f ? 0.0f : (w > 1.0f ? 1.0f : w);
        }
        case FN_TRIANGLE: {
            float f = a[0] - floorf(a[0]);
            return f < 0.5f ? f * 2.0f : 2.0f - f * 2.0f;
        }
        case FN_SQUARE: {
            float f = a[0] - floorf(a[0]);
            return f < a[1] ? 1.0f : 0.0f;
        }
        case FN_TIME: {
            // a[0] is the period in seconds; returns t/period wrapped to [0,1).
            float s = a[0];
            if (s <= 0) return 0;
            float r = g_runT / s;
            return r - floorf(r);
        }
        case FN_PERLIN1D:   return perlin1D_f(a[0]);
        case FN_PERLIN2D:   return perlin2D_f(a[0], a[1]);
        case FN_RANDOM:     return (float)random(0, 10000) / 10000.0f;
        case FN_HASH: {
            // Cheap 32-bit hash for stable per-pixel randomness (floor matches JS).
            int32_t xi = (int32_t)floorf(a[0] * 1000.0f);
            uint32_t x = (uint32_t)xi;
            x ^= x >> 16; x *= 0x7feb352d;
            x ^= x >> 15; x *= 0x846ca68b;
            x ^= x >> 16;
            return (x & 0xFFFFFF) * (1.0f / 16777216.0f);
        }
        case FN_VU:     return audio::vu();
        case FN_PEAK:   return audio::peak();
        case FN_PITCH:  return audio::pitch();
        case FN_BEAT:   return audio::beat();
        case FN_BAND:   return audio::band((int)a[0]);
        case FN_BASS:   return (audio::band(0) + audio::band(1)) * 0.5f;
        case FN_MID:    return (audio::band(3) + audio::band(4)) * 0.5f;
        case FN_TREBLE: return (audio::band(6) + audio::band(7)) * 0.5f;
        case FN_MOTION: return 0.0f; // ESP-NOW removed; slot kept so old patterns still compile
        case FN_GATE:
        case FN_FADE:   return settings.audioGateEnabled ? (float)g_gateEnvelope : 1.0f;
        case FN_MAD:    return audio::mad() / 30000.0f;
    }
    return 0.0f;
}

// ── Hot path: execute bytecode for one pixel. ──
bool exec(const Program* p, float* vars, RunResult& out) {
    if (!p || p->code.empty()) return false;

    float stack[STACK_DEPTH];
    int   sp = 0;
    const uint8_t* ip   = p->code.data();
    const uint8_t* end  = ip + p->code.size();
    const float*   K    = p->consts.data();

    out.useRGB = false;
    out.h = 0; out.s = 1; out.v = 1;
    out.r = 0; out.g = 0; out.b = 0;

    g_runT = vars[VAR_T];

    while (ip < end) {
        uint8_t op = *ip++;
        switch (op) {
            case OP_HALT: return true;
            case OP_PUSH_CONST:
                if (sp >= STACK_DEPTH) return false;
                stack[sp++] = K[*ip++];
                break;
            case OP_PUSH_VAR:
                if (sp >= STACK_DEPTH) return false;
                stack[sp++] = vars[*ip++];
                break;
            case OP_STORE_VAR:
                if (sp <= 0) return false;
                vars[*ip++] = stack[--sp];
                break;
            case OP_ADD: stack[sp-2] += stack[sp-1]; sp--; break;
            case OP_SUB: stack[sp-2] -= stack[sp-1]; sp--; break;
            case OP_MUL: stack[sp-2] *= stack[sp-1]; sp--; break;
            case OP_DIV:
                stack[sp-2] = (stack[sp-1] != 0.0f) ? stack[sp-2] / stack[sp-1] : 0.0f;
                sp--; break;
            case OP_MOD: {
                float r = stack[sp-1];
                float l = stack[sp-2];
                stack[sp-2] = (r != 0.0f) ? (l - floorf(l / r) * r) : 0.0f;
                sp--; break;
            }
            case OP_NEG: stack[sp-1] = -stack[sp-1]; break;
            case OP_LT: stack[sp-2] = stack[sp-2] <  stack[sp-1] ? 1.0f : 0.0f; sp--; break;
            case OP_GT: stack[sp-2] = stack[sp-2] >  stack[sp-1] ? 1.0f : 0.0f; sp--; break;
            case OP_LE: stack[sp-2] = stack[sp-2] <= stack[sp-1] ? 1.0f : 0.0f; sp--; break;
            case OP_GE: stack[sp-2] = stack[sp-2] >= stack[sp-1] ? 1.0f : 0.0f; sp--; break;
            case OP_EQ: stack[sp-2] = fabsf(stack[sp-2] - stack[sp-1]) < 1e-5f ? 1.0f : 0.0f; sp--; break;
            case OP_NE: stack[sp-2] = fabsf(stack[sp-2] - stack[sp-1]) >= 1e-5f ? 1.0f : 0.0f; sp--; break;
            case OP_JMP: {
                int16_t rel = (int16_t)(ip[0] | (ip[1] << 8));
                ip += 2 + rel;
                break;
            }
            case OP_JMP_FALSE: {
                int16_t rel = (int16_t)(ip[0] | (ip[1] << 8));
                ip += 2;
                if (stack[--sp] == 0.0f) ip += rel;
                break;
            }
            case OP_CALL: {
                uint8_t fn   = *ip++;
                uint8_t argc = *ip++;
                if (argc > 4) argc = 4;
                float args[4] = {0,0,0,0};
                for (int i = argc - 1; i >= 0; i--) args[i] = stack[--sp];
                if (sp >= STACK_DEPTH) return false;
                stack[sp++] = callFn(fn, args, argc);
                break;
            }
            case OP_HSV: {
                out.useRGB = false;
                float vv = stack[--sp];
                float ss = stack[--sp];
                float hh = stack[--sp];
                out.h = hh; out.s = ss; out.v = vv;
                break;
            }
            case OP_RGB: {
                out.useRGB = true;
                float bb = stack[--sp];
                float gg = stack[--sp];
                float rr = stack[--sp];
                out.r = rr; out.g = gg; out.b = bb;
                break;
            }
            case OP_DROP: if (sp > 0) sp--; break;
            default: return false;
        }
    }
    return true;
}

} // namespace vm

// ─── Audio module ────────────────────────────────────────────────────────────
//
// One FreeRTOS task at prio 1 owns the mic. It samples a window, runs an FFT,
// extracts an RMS level, dominant pitch, MAD (DeafDoorbell metric), and 8
// logarithmic bands, and writes them into `g_snap` (guarded by `g_snapMu`).
//
namespace audio {

constexpr int   SAMPLE_RATE      = 16000;
constexpr int   FFT_N            = 256;
constexpr int   BAND_COUNT       = 8;
constexpr float DC_BLOCK         = 0.997f;   // HPF to kill DC offset from MAX4466
constexpr float ANALOG_MAD_SCALE = 8.0f;     // Matches DeafDoorbell's 0..30000 MAD scale

// Band edges as FFT bin indices. With 16 kHz / 256 = 62.5 Hz/bin, this gives:
//   0: 62-187 Hz, 1: 187-375, 2: 375-687, 3: 687-1250,
//   4: 1250-2375, 5: 2375-4500, 6: 4500-7500, 7: 7500-8000
static const uint8_t kBandEdge[BAND_COUNT + 1] =
    { 1, 3, 6, 11, 20, 38, 72, 120, 128 };

struct Snap {
    float vu      = 0.0f;
    float peak    = 0.0f;
    float pitch   = 0.0f;
    float beat    = 0.0f;
    float mad     = 0.0f;
    float madPeak = 0.0f;
    int   rawAdc  = 0;
    float bands[BAND_COUNT] = {0};
    float hz[BAND_COUNT] = {0};
    float magnitudes[BAND_COUNT] = {0};
    uint32_t sequence = 0;
};

static Snap                g_snap;
static portMUX_TYPE        g_snapMu = portMUX_INITIALIZER_UNLOCKED;
static volatile bool       g_audioRunning = false;
static TaskHandle_t        g_audioTaskHandle = nullptr;

float vu()     { float v; portENTER_CRITICAL(&g_snapMu); v = g_snap.vu;     portEXIT_CRITICAL(&g_snapMu); return v; }
float peak()   { float v; portENTER_CRITICAL(&g_snapMu); v = g_snap.peak;   portEXIT_CRITICAL(&g_snapMu); return v; }
float pitch()  { float v; portENTER_CRITICAL(&g_snapMu); v = g_snap.pitch;  portEXIT_CRITICAL(&g_snapMu); return v; }
float beat()   { float v; portENTER_CRITICAL(&g_snapMu); v = g_snap.beat;   portEXIT_CRITICAL(&g_snapMu); return v; }
float mad()    { float v; portENTER_CRITICAL(&g_snapMu); v = g_snap.mad;    portEXIT_CRITICAL(&g_snapMu); return v; }
int   rawAdc() { int   v; portENTER_CRITICAL(&g_snapMu); v = g_snap.rawAdc; portEXIT_CRITICAL(&g_snapMu); return v; }
float band(int n) {
    if (n < 0) n = 0; if (n >= BAND_COUNT) n = BAND_COUNT - 1;
    float v; portENTER_CRITICAL(&g_snapMu); v = g_snap.bands[n]; portEXIT_CRITICAL(&g_snapMu); return v;
}

void getSnap(Snap& dst, bool resetMadPeak = false) {
    portENTER_CRITICAL(&g_snapMu);
    dst = g_snap;
    if (resetMadPeak) g_snap.madPeak = g_snap.mad;
    portEXIT_CRITICAL(&g_snapMu);
}

#ifdef EMBER_C6
#include "C6Mic.h"
#endif
static bool setupI2S() {
    if (settings.micSel >= 0) {
        pinMode(settings.micSel, OUTPUT);
        digitalWrite(settings.micSel, LOW);
    }
#ifdef EMBER_C6
    return beginMic();
#else
    i2s_config_t cfg = {};
    cfg.mode                 = (i2s_mode_t)(I2S_MODE_MASTER | I2S_MODE_RX);
    cfg.sample_rate          = SAMPLE_RATE;
    cfg.bits_per_sample      = I2S_BITS_PER_SAMPLE_32BIT;
    cfg.channel_format       = I2S_CHANNEL_FMT_ONLY_LEFT;
    cfg.communication_format = (i2s_comm_format_t)I2S_COMM_FORMAT_STAND_I2S;
    cfg.intr_alloc_flags     = ESP_INTR_FLAG_LEVEL1;
    cfg.dma_buf_count        = 4;
    cfg.dma_buf_len          = 256;
    cfg.use_apll             = false;
    cfg.tx_desc_auto_clear   = false;
    cfg.fixed_mclk           = 0;

    if (i2s_driver_install(I2S_NUM_0, &cfg, 0, nullptr) != ESP_OK) return false;

    i2s_pin_config_t pins = {};
    pins.mck_io_num = I2S_PIN_NO_CHANGE;
    pins.bck_io_num   = settings.micBCLK;
    pins.ws_io_num    = settings.micWS;
    pins.data_out_num = I2S_PIN_NO_CHANGE;
    pins.data_in_num  = settings.micData;
    if (i2s_set_pin(I2S_NUM_0, &pins) != ESP_OK) {
        i2s_driver_uninstall(I2S_NUM_0);
        return false;
    }
    return true;
#endif
}

static bool isADC1Gpio(int gpio) { return validPin(gpio) && gpio <= 4; }

// ── Sampling ──
#ifdef EMBER_C6
static int32_t stereo[FFT_N * 2];
static volatile uint32_t blocks, failures, leftPeak, rightPeak;
#endif
static int32_t i2sBuf[FFT_N];

static bool sampleI2S(float* out, float& dcState, float& rawMadOut) {
#ifdef EMBER_C6
    // Read complete 64-clock frames and monitor both slots for wiring diagnostics.
    size_t received = 0;
    if (i2s_channel_read(rx, stereo, sizeof(stereo), &received, 60) != ESP_OK ||
        received != sizeof(stereo)) {
        ++failures;
        return false;
    }
    uint32_t left = 0, right = 0;
    for (int i = 0; i < FFT_N; ++i) {
        i2sBuf[i] = stereo[2*i];
        left = max(left, (uint32_t)abs(stereo[2*i] >> 8));
        right = max(right, (uint32_t)abs(stereo[2*i+1] >> 8));
    }
    // After 64 consecutive bit-for-bit zero blocks, briefly bias the
    // input with the chip's weak pull-up. Discard probe and queued frames.
    static int zeros = 0, probe = 0;
    static bool tested = false;
    if (!tested && !probe) zeros = (left || right) ? 0 : zeros + 1;
    if (!tested && zeros >= 64) {
        const auto pin = (gpio_num_t)settings.micData;
        if (probe == 0) gpio_pullup_en(pin);
        if (++probe == 10) {
            gpio_pullup_dis(pin);
            Serial.printf("Mic DO weak pull-up test L/R=%lu/%lu (zero before probe)\n",
                          (unsigned long)left, (unsigned long)right);
        }
        if (probe == 20) {
            tested = true;
            probe = 0;
            ++blocks;
        }
        return false;
    }
    leftPeak = left;
    rightPeak = right;
    ++blocks;
#else
    int got = 0;
    uint32_t deadline = millis() + 60;
    while (got < FFT_N && (int32_t)(millis() - deadline) < 0) {
        size_t bytesRead = 0;
        size_t want = (size_t)(FFT_N - got) * sizeof(int32_t);
        if (i2s_read(I2S_NUM_0, i2sBuf + got, want, &bytesRead, pdMS_TO_TICKS(25)) != ESP_OK)
            return false;
        got += (int)(bytesRead / sizeof(int32_t));
    }
    if (got < FFT_N) return false;
#endif
    float madSum = 0.0f;
    for (int i = 0; i < FFT_N; i++) {
        float s = (float)(i2sBuf[i] >> 8);        // -2^23..2^23
        float x = s - dcState;
        dcState = dcState + (1.0f - DC_BLOCK) * x;
        float norm = x * (1.0f / 8388608.0f);    // → ~[-1, 1]
        out[i] = norm;
        madSum += fabsf(norm) * 2048.0f;
    }
    rawMadOut = (madSum / (float)FFT_N) * ANALOG_MAD_SCALE * settings.micGain;
    return true;
}

#ifndef EMBER_C6
#include "C3Analog.h"
#endif
static bool sampleADC(float* out, float& dcState, float& iirPrevIn, float& iirPrevOut, float& rawMadOut, int& rawAdcOut) {
    float madSum = 0.0f;
#ifndef EMBER_C6
    if (dmaRunning) return readAnalog(out, iirPrevIn, iirPrevOut, rawMadOut, rawAdcOut);
#endif
    int lastSample = 0;
    constexpr int kChunk = 32;
    for (int base = 0; base < FFT_N; base += kChunk) {
        int limit = base + kChunk;
        if (limit > FFT_N) limit = FFT_N;
        if (g_rmtAdcMu) xSemaphoreTake(g_rmtAdcMu, portMAX_DELAY);
        int64_t chunkT0 = esp_timer_get_time();
        for (int i = base; i < limit; i++) {
            int v = analogRead(settings.micADCPin);
            lastSample = v;
            float inSample = (float)v;

            // DC-blocking IIR high-pass filter (~78Hz cutoff at 16kHz)
            float iirOut = inSample - iirPrevIn + (0.97f * iirPrevOut);
            iirPrevIn  = inSample;
            iirPrevOut = iirOut;
            madSum += fabsf(iirOut);

            // Ember FFT normalized sample
            float x = inSample - dcState;
            dcState = dcState + (1.0f - DC_BLOCK) * x;
            out[i] = x * (1.0f / 2048.0f);

            int64_t targetUs = chunkT0 + (((int64_t)(i - base + 1) * 1000000LL) / SAMPLE_RATE);
            int64_t remUs = targetUs - esp_timer_get_time();
            if (remUs > 0 && remUs < 500) delayMicroseconds((uint32_t)remUs);
        }
        if (g_rmtAdcMu) xSemaphoreGive(g_rmtAdcMu);
        // Yield cleanly to same-priority loopTask so auto-cycle, WS pushes, and OTA stay responsive.
        if (base == 96) vTaskDelay(1);
        else taskYIELD();
    }

    rawAdcOut = lastSample;
    rawMadOut = (madSum / (float)FFT_N) * ANALOG_MAD_SCALE * settings.micGain;
    return true;
}

// ── Task ──
static float vReal[FFT_N];
static float vImag[FFT_N];
static ArduinoFFT<float> g_fft(vReal, vImag, FFT_N, (float)SAMPLE_RATE);

static void audioTask(void*) {
    if (g_rmtAdcMu && settings.micSource == 2) xSemaphoreTake(g_rmtAdcMu, portMAX_DELAY);
    float dcState = 0;
    if (settings.micSource == 2) {
#ifndef EMBER_C6
        dmaRunning = beginAnalog(settings.micADCPin);
        Serial.println(dmaRunning ? "ADC: DMA 16 kHz" : "ADC: polling fallback");
        if (!dmaRunning)
#endif
            dcState = analogRead(settings.micADCPin);
    }
    if (g_rmtAdcMu && settings.micSource == 2) xSemaphoreGive(g_rmtAdcMu);
    float iirPrevIn  = dcState;
    float iirPrevOut = 0.0f;
    float bandsSmoothed[BAND_COUNT] = {0};
    float vuSmoothed  = 0.0f;
    float madSmoothed = 0.0f;
    float peakLevel   = 0.0f;
    float beatLevel   = 0.0f;
    float prevVU      = 0.0f;
    uint32_t lastAudioMs = millis();

    g_audioRunning = true;
    Serial.printf("audio: source=%d running (ADC=%d, softGND=%d)\n",
                  settings.micSource, settings.micADCPin, settings.micGndPin);

    while (g_audioRunning) {
        if (g_otaInProgress) { lastAudioMs = millis(); vTaskDelay(pdMS_TO_TICKS(25)); continue; }
        bool  ok     = false;
        float rawMad = 0.0f;
        int   lastAdc = 0;
        if (settings.micSource == 1)      ok = sampleI2S(vReal, dcState, rawMad);
        else if (settings.micSource == 2) ok = sampleADC(vReal, dcState, iirPrevIn, iirPrevOut, rawMad, lastAdc);
        if (!ok) { lastAudioMs = millis(); vTaskDelay(pdMS_TO_TICKS(50)); continue; }

        uint32_t nowMs = millis();
        float dt = (nowMs - lastAudioMs) * 0.001f;
        if (dt < 0.0f) dt = 0.0f;
        if (dt > 0.5f) dt = 0.5f;
        lastAudioMs = nowMs;

        if (rawMad > 65000.0f) rawMad = 65000.0f;

        // FFT setup: imag = 0, then window/compute/magnitudes.
        memset(vImag, 0, sizeof(vImag));
        g_fft.windowing(FFTWindow::Hamming, FFTDirection::Forward);
        g_fft.compute(FFTDirection::Forward);
        g_fft.complexToMagnitude();

        float bandsNew[BAND_COUNT], hz[BAND_COUNT], magnitudes[BAND_COUNT];
        float bandSum = 0;
        int   bandPeakIdx = 0;
        float bandPeak    = 0;
        for (int b = 0; b < BAND_COUNT; b++) {
            int  a = kBandEdge[b], z = kBandEdge[b+1];
            float sum = 0;
            int strongest = a;
            for (int k = a; k < z; k++) {
                sum += vReal[k];
                if (vReal[k]>vReal[strongest]) strongest = k;
            }
            hz[b] = strongest * ((float)SAMPLE_RATE / FFT_N);
            magnitudes[b] = vReal[strongest];
            float mag = sum / (float)(z - a);
            // Samples are normalized in [-1, 1], so scale normalized FFT magnitudes into usable curves.
            float shaped = log1pf(mag * 0.85f) * settings.micGain;
            if (shaped < 0) shaped = 0;
            if (shaped > 1) shaped = 1;
            bandsNew[b] = shaped;
            bandSum += shaped;
            if (shaped > bandPeak) { bandPeak = shaped; bandPeakIdx = b; }
        }

        float vuNew = bandSum / (float)BAND_COUNT;
        float pitchNew = (float)bandPeakIdx / (float)(BAND_COUNT - 1);

        // EMA smoothing (settings.micSmoothing in 0..0.95).
        float a = settings.micSmoothing;
        if (a < 0) a = 0; if (a > 0.95f) a = 0.95f;
        float oneMinusA = 1.0f - a;
        for (int b = 0; b < BAND_COUNT; b++) {
            bandsSmoothed[b] = bandsSmoothed[b] * a + bandsNew[b] * oneMinusA;
        }
        vuSmoothed  = vuSmoothed  * a + vuNew  * oneMinusA;
        madSmoothed = madSmoothed * 0.45f + rawMad * 0.55f;

        // Peak with dt-scaled slow decay.
        if (vuSmoothed > peakLevel) peakLevel = vuSmoothed;
        else                        peakLevel *= expf(-dt * 2.5f);

        // Beat: trigger when level rises sharply, then decay quickly (dt-scaled).
        float dv = vuSmoothed - prevVU;
        if (dv > 0.08f) beatLevel = 1.0f;
        else            beatLevel *= expf(-dt * 8.0f);
        prevVU = vuSmoothed;

        // Publish.
        portENTER_CRITICAL(&g_snapMu);
        g_snap.vu     = vuSmoothed;
        g_snap.peak   = peakLevel;
        g_snap.pitch  = pitchNew;
        g_snap.beat   = beatLevel;
        ++g_snap.sequence;
        memcpy(g_snap.hz,hz,sizeof(hz));
        memcpy(g_snap.magnitudes,magnitudes,sizeof(magnitudes));
        g_snap.mad    = madSmoothed;
        g_snap.rawAdc = lastAdc;
        if (rawMad > g_snap.madPeak) g_snap.madPeak = rawMad;
        for (int b = 0; b < BAND_COUNT; b++) g_snap.bands[b] = bandsSmoothed[b];
        portEXIT_CRITICAL(&g_snapMu);

        // CRITICAL on single-core ESP32-C3: yield to FreeRTOS scheduler so
        // RenderTask (prio 2) and loop() can run without starvation!
        vTaskDelay(1);
    }

#ifdef EMBER_C6
    endMic();
#else
    if (dmaRunning) { adc_digi_stop(); adc_digi_deinitialize(); dmaRunning = false; }
    if (settings.micSource == 1) i2s_driver_uninstall(I2S_NUM_0);
#endif

    g_audioTaskHandle = nullptr;
    vTaskDelete(nullptr);
}

static void setAudioError(const String& msg) {
    if (g_stateMu) xSemaphoreTake(g_stateMu, portMAX_DELAY);
    g_audioError = msg;
    if (g_stateMu) xSemaphoreGive(g_stateMu);
    if (!msg.isEmpty()) Serial.println(msg);
}

static void start() {
    if (g_audioTaskHandle) return;
    setAudioError("");
    if (settings.micSource == 0) return;

    if (settings.micSource == 1) {
        if (settings.micBCLK == settings.pixelPin ||
            settings.micWS   == settings.pixelPin ||
            settings.micData == settings.pixelPin) {
            setAudioError("audio: I2S pins (" + String(settings.micBCLK) + "," +
                          String(settings.micWS) + "," + String(settings.micData) +
                          ") collide with LED pin " + String(settings.pixelPin));
            return;
        }
        if (settings.micBCLK == settings.micWS ||
            settings.micBCLK == settings.micData ||
            settings.micWS   == settings.micData) {
            setAudioError("audio: duplicate I2S pins (" + String(settings.micBCLK) + "," +
                          String(settings.micWS) + "," + String(settings.micData) + ")");
            return;
        }
        int pins[] = {settings.pixelPin, settings.mirrorA, settings.mirrorB,
                      settings.micBCLK, settings.micWS, settings.micData, settings.micSel};
        uint32_t used = 0;
        for (int i = 0; i < 7; ++i) {
            int p = pins[i];
            if (p == -1 && (i == 1 || i == 2 || i == 6)) continue;
            if (!validPin(p) || (used & (1UL << p))) {
                setAudioError("audio: invalid or shared GPIO " + String(p));
                return;
            }
            used |= 1UL << p;
        }
        if (!setupI2S()) {
            setAudioError("audio: I2S setup failed");
            return;
        }
    } else if (settings.micSource == 2) {
        if (!isADC1Gpio(settings.micADCPin)) {
            setAudioError("audio: GPIO " + String(settings.micADCPin) + " is not ADC1 (use 0-4)");
            return;
        }
        if (settings.micADCPin == settings.pixelPin || settings.micADCPin == settings.mirrorA || settings.micADCPin == settings.mirrorB) {
            setAudioError("audio: ADC pin " + String(settings.micADCPin) +
                          " collides with LED pin " + String(settings.pixelPin));
            return;
        }
        // Assert soft ground on micGndPin (e.g. GPIO 4) when valid and not colliding
        if (settings.micGndPin >= 0 && validPin(settings.micGndPin) && settings.micGndPin != settings.mirrorA && settings.micGndPin != settings.mirrorB &&
            settings.micGndPin != settings.pixelPin &&
            settings.micGndPin != settings.micADCPin) {
            pinMode(settings.micGndPin, OUTPUT);
            digitalWrite(settings.micGndPin, LOW);
            Serial.printf("audio: soft GND enabled on GPIO %d\n", settings.micGndPin);
        } else if (settings.micGndPin >= 0) {
            setAudioError("audio: Soft GND pin " + String(settings.micGndPin) + " collides or invalid; disabled");
        }
        pinMode(settings.micADCPin, INPUT);
        analogReadResolution(12);
        analogSetPinAttenuation(settings.micADCPin, ADC_11db);
    }

    // Priority 1 so RenderTask (Priority 2) and AsyncTCP (Priority 3) preempt audio cleanly
    xTaskCreatePinnedToCore(audioTask, "audio", 6144, nullptr, 1, &g_audioTaskHandle, 0);
}

} // namespace audio

// ─── Live program (atomic swap) ──────────────────────────────────────────────
std::atomic<vm::Program*> g_program{nullptr};

static void installProgram(vm::Program* p) {
    if (g_progMu) xSemaphoreTake(g_progMu, portMAX_DELAY);
    vm::Program* old = g_program.exchange(p, std::memory_order_relaxed);
    if (g_progMu) xSemaphoreGive(g_progMu);
    if (old) delete old;
}

static bool recompile(const String& source, String& errOut) {
    String command = source;
    command.trim();
    if (command == "cymaticCube();") {
        auto p = new vm::Program();
        p->cymatic = true;
        installProgram(p);
        errOut = "";
        return true;
    }
    vm::Compiler c(source);
    for (int i=0;i<kShowcaseCount;i++) {
        if (command==kShowcasePatterns[i].code) {
            c.prog.preset=i;
            c.prog.reactive=command.indexOf("band(")>=0 || command.indexOf("vu(")>=0 ||
                command.indexOf("beat(")>=0 || command.indexOf("pitch(")>=0 ||
                command.indexOf("bass(")>=0 || command.indexOf("mid(")>=0 || command.indexOf("treble(")>=0;
            c.prog.sun=!strcmp(kShowcasePatterns[i].name,"Bass Sun");
            break;
        }
    }
    if (!c.compile()) {
        errOut = c.err;
        return false;
    }
    installProgram(new vm::Program(std::move(c.prog)));
    errOut = "";
    return true;
}

// ─── Native ESP-IDF RMT WS2812B Driver (ESP32-C3 safe) ──────────────────────
static uint8_t  g_grbBuf[MAX_PIXELS * 3];
static bool     g_rmtInited  = false;

#ifdef EMBER_C6
#include "MirrorOutput.h"
#else
static void IRAM_ATTR ws2812_rmt_adapter(const void* src, rmt_item32_t* dest,
                                         size_t src_size, size_t wanted_num,
                                         size_t* translated_size, size_t* item_num) {
    if (src == nullptr || dest == nullptr) {
        *translated_size = 0;
        *item_num = 0;
        return;
    }
    // 80MHz APB / clk_div 2 = 40MHz (25ns per tick)
    // WS2812B: T0H=400ns (16), T0L=850ns (34); T1H=800ns (32), T1L=450ns (18)
    const rmt_item32_t bit0 = {{{ 16, 1, 34, 0 }}};
    const rmt_item32_t bit1 = {{{ 32, 1, 18, 0 }}};
    size_t size = 0;
    size_t num  = 0;
    const uint8_t* psrc = (const uint8_t*)src;
    rmt_item32_t* pdest = dest;
    while (size < src_size && (num + 8) <= wanted_num) {
        uint8_t b = *psrc++;
        for (int i = 0; i < 8; i++) {
            pdest->val = (b & 0x80) ? bit1.val : bit0.val;
            pdest++;
            b <<= 1;
        }
        num += 8;
        size++;
    }
    *translated_size = size;
    *item_num = num;
}

#endif
static bool g_stripIsBlack = false;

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
    switch (r) {
        case ESP_RST_POWERON:  return "poweron";
        case ESP_RST_EXT:      return "ext";
        case ESP_RST_SW:       return "sw";
        case ESP_RST_PANIC:    return "panic";
        case ESP_RST_INT_WDT:  return "int_wdt";
        case ESP_RST_TASK_WDT: return "task_wdt";
        case ESP_RST_WDT:      return "wdt";
        case ESP_RST_BROWNOUT: return "brownout";
#ifdef ESP_RST_USB
        case ESP_RST_USB:      return "usb";
#endif
        default:               return "other";
    }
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

static void initBrownoutGuard() {
    g_lastResetReason = (int)esp_reset_reason();
    g_bootMs = millis();
    if (!g_pwrPrefs.begin("ember_pwr", false)) {
        Serial.println("[pwr] NVS open failed");
        return;
    }
    g_brownoutCount = g_pwrPrefs.getUInt("brownouts", 0);

    if (g_lastResetReason == ESP_RST_BROWNOUT) {
        g_brownoutCount++;
        g_pwrPrefs.putUInt("brownouts", g_brownoutCount);
        g_brownoutLockout = (g_brownoutCount >= kBrownoutLockThreshold);
        Serial.printf("[pwr] brownout detected! count=%lu lockout=%d\n",
                      (unsigned long)g_brownoutCount, g_brownoutLockout ? 1 : 0);
    } else {
        // Clean power cycle / manual reset clears lockout automatically so unplugging
        // and moving to good power restores normal operation without manual API resets.
        g_brownoutLockout = false;
        g_brownoutCount = 0;
        g_pwrPrefs.putUInt("brownouts", 0);
        g_pwrPrefs.putBool("lockout", false);
        Serial.printf("[pwr] reset=%s (clean boot, lockout cleared)\n",
                      resetReasonLabel(g_lastResetReason));
    }

    if (statusLedAvailable()) {
        pinMode(kStatusLedPin, OUTPUT);
        setStatusLedLevel(0);
    }
}

static void startBrownoutRamp() {
    g_bootMs = millis();
    g_brownoutCleared = false;
    if (g_brownoutLockout) {
        Serial.println("[pwr] BROWNOUT LOCKOUT active: LED strip forced OFF, onboard LED signaling BROWN OUT");
    }
}

static void resetBrownoutGuard() {
    g_brownoutCount = 0;
    g_brownoutLockout = false;
    g_brownoutCleared = true;
    g_pwrPrefs.putUInt("brownouts", 0);
    g_pwrPrefs.putBool("lockout", false);
    setStatusLedLevel(0);
    Serial.println("[pwr] brownout lockout cleared");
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
        Serial.println("[pwr] stable boot: brownout counter cleared");
    }
}

static uint32_t ledFrames = 0;
static void showStrip(bool forceSend = false, int countOverride = -1) {
    if (!g_rmtInited) return;
    const int n = constrain((countOverride > 0) ? countOverride : settings.pixelCount, 1, MAX_PIXELS);
    uint32_t scale = g_brownoutLockout ? 0 : (uint32_t)constrain(settings.brightness, 0, 255);

    uint32_t rawSum = 0;
    if (scale > 0) {
        for (int i = 0; i < n; i++) {
            rawSum += (uint32_t)leds[i].r + (uint32_t)leds[i].g + (uint32_t)leds[i].b;
        }
    }

    bool allBlack = (rawSum == 0 || scale == 0);
    if (!allBlack) {
        // Safe power cap for 100 pixels (~450mA USB budget) to prevent 5V rail brownouts
        if (settings.powerCap) {
            constexpr uint32_t kMaxChannelSum = 9000UL;
            uint32_t scaledSum = (rawSum * scale) >> 8;
            if (scaledSum > kMaxChannelSum) {
                scale = (kMaxChannelSum << 8) / rawSum;
            }
        }

        uint32_t outSum = 0;
        for (int i = 0; i < n; i++) {
            uint8_t g = (uint8_t)(((uint32_t)leds[i].g * scale) >> 8);
            uint8_t r = (uint8_t)(((uint32_t)leds[i].r * scale) >> 8);
            uint8_t b = (uint8_t)(((uint32_t)leds[i].b * scale) >> 8);
            g_grbBuf[i * 3 + 0] = g;
            g_grbBuf[i * 3 + 1] = r;
            g_grbBuf[i * 3 + 2] = b;
            outSum += (uint32_t)g + (uint32_t)r + (uint32_t)b;
        }
        allBlack = (outSum == 0);
    }

    if (allBlack) {
        if (g_stripIsBlack && !forceSend) {
            return; // Strip is already black; keep LED pin silent so ADC has zero RMT noise
        }
        memset(g_grbBuf, 0, n * 3);
        g_stripIsBlack = true;
    } else {
        g_stripIsBlack = false;
    }

    if (g_rmtAdcMu) xSemaphoreTake(g_rmtAdcMu, portMAX_DELAY);
    if (!g_otaInProgress) {
#ifdef EMBER_C6
        writePixels(g_grbBuf, n * 3);
#else
        rmt_write_sample(RMT_CHANNEL_0, g_grbBuf, n * 3, true);
#endif
        ++ledFrames;
        delayMicroseconds(60);
    }
    if (g_rmtAdcMu) xSemaphoreGive(g_rmtAdcMu);
}

static void initFastLED() {
#ifdef EMBER_C6
    g_rmtInited = beginPixels();
    if (!g_rmtInited) Serial.println("RMT init failed");
#else
    if (g_rmtInited) {
        rmt_driver_uninstall(RMT_CHANNEL_0);
        g_rmtInited = false;
    }
    memset(leds, 0, sizeof(leds));
    memset(g_grbBuf, 0, sizeof(g_grbBuf));

    rmt_config_t config = {};
    config.rmt_mode = RMT_MODE_TX;
    config.channel = RMT_CHANNEL_0;
    config.gpio_num = (gpio_num_t)settings.pixelPin;
    config.clk_div = 2; // 40MHz (25ns tick)
    config.mem_block_num = 2; // Use both TX blocks (96 words) on ESP32-C3
    config.tx_config.loop_en = false;
    config.tx_config.carrier_en = false;
    config.tx_config.idle_output_en = true;
    config.tx_config.idle_level = RMT_IDLE_LEVEL_LOW;

    if (rmt_config(&config) == ESP_OK &&
        rmt_driver_install(RMT_CHANNEL_0, 0, 0) == ESP_OK &&
        rmt_translator_init(RMT_CHANNEL_0, ws2812_rmt_adapter) == ESP_OK) {
        g_rmtInited = true;
    } else {
        Serial.println("RMT WS2812B init failed");
    }

#endif
    fill_solid(leds, MAX_PIXELS, CRGB::Black);
    showStrip(true, settings.pixelCount);
}

// Quintic smootherstep, then gamma 2.2 so WS2812 steps look even.
static float shapeGateEnvelope(float lin) {
    if (lin <= 0.0f) return 0.0f;
    if (lin >= 1.0f) return 1.0f;
    float shaped = lin * lin * lin * (lin * (lin * 6.0f - 15.0f) + 10.0f);
    return powf(shaped, 2.2f);
}

static inline uint8_t safeByte(float v) {
    if (!std::isfinite(v) || v <= 0.0f) return 0;
    if (v >= 255.0f) return 255;
    return (uint8_t)v;
}

// ─── LED render task ─────────────────────────────────────────────────────────
#include "CymaticRipples.h"

static void renderTask(void*) {
    uint32_t frameCounter = 0, previousWrites = ledFrames, activeUs = 0;
    uint32_t         lastFpsTick  = millis();
    uint32_t         lastFrameMs  = millis();
    float            vars[vm::MAX_VARS];

    for (;;) {
        if (g_otaInProgress) {
            lastFrameMs = millis();
            vTaskDelay(pdMS_TO_TICKS(20));
            continue;
        }

        const int64_t frameStartUs = esp_timer_get_time();
        uint32_t frameStartMs = millis();
        uint32_t now = frameStartMs;
        float dt = (now - lastFrameMs) * 0.001f;
        if (dt < 0.0f) dt = 0.0f;
        if (dt > 0.1f) dt = 0.1f;
        lastFrameMs = now;

        // ── Audio Gate Envelope (attack ~2s, release ~3.5s, 400ms quiet hold) ──
        float env = 1.0f;
        if (settings.audioGateEnabled && settings.micSource != 0) {
            float curMad = audio::mad();
            float threshX = (float)settings.gateThreshold;
            float threshY = threshX * 0.85f; // Hysteresis floor Y = 85% of X

            if (curMad >= threshX) {
                g_gateActive = true;
                g_gateQuietTiming = false;
            } else if (curMad < threshY) {
                if (g_gateActive) {
                    if (!g_gateQuietTiming) {
                        g_gateQuietTiming = true;
                        g_gateQuietSince = now;
                    } else if ((uint32_t)(now - g_gateQuietSince) >= 400) {
                        g_gateActive = false;
                        g_gateQuietTiming = false;
                    }
                }
            } else {
                // Between Y and X: keep the current state and don't start the release hold.
                g_gateQuietTiming = false;
            }

            float lin = g_gateLinear;
            if (g_gateActive) {
                lin += dt * 0.5f; // +0.5/sec -> ~2.0 seconds for 0 -> 1
                if (lin > 1.0f) lin = 1.0f;
            } else {
                lin -= dt * 0.28f; // -0.28/sec -> ~3.5 seconds for 1 -> 0
                if (lin < 0.0f) lin = 0.0f;
            }
            g_gateLinear = lin;
            env = shapeGateEnvelope(lin);
            g_gateEnvelope = env;
        } else {
            g_gateActive      = true;
            g_gateLinear      = 1.0f;
            g_gateEnvelope    = 1.0f;
            g_gateQuietTiming = false;
            env               = 1.0f;
        }

        if (g_stateMu) xSemaphoreTake(g_stateMu, portMAX_DELAY);
        int n = constrain(settings.pixelCount, 1, MAX_PIXELS);
        int txCount = n;
        if (g_clearTailTo > n) {
            txCount = constrain((int)g_clearTailTo, n, MAX_PIXELS);
            g_clearTailTo = 0;
        }
        if (g_stateMu) xSemaphoreGive(g_stateMu);

        if (g_progMu) xSemaphoreTake(g_progMu, portMAX_DELAY);
        vm::Program* p = g_program.load(std::memory_order_relaxed);
        static float clock=0, sunHue=0, sunPower=0, sunHz=0;
        const PatternTune tune=p && p->preset>=0?tunes[p->preset]:PatternTune{};
        clock+=dt*tune.speed*.01f;
        float t=clock;
        uint8_t mixAmount=tune.trail?safeByte(255*(1-expf(-dt*1000/tune.trail))):255;

        if (p && p->reactive && !p->sun && tune.threshold>0 && audio::mad()<=tune.threshold) env=0;
        // Fast-path when completely faded out: clear strip without running VM for 500 pixels
        if (env <= 0.0005f) {
            fill_solid(leds, txCount, CRGB::Black);
        } else if (p && p->cymatic) {
            cymatic::render(n, dt, env);
            if (txCount > n) fill_solid(leds+n, txCount-n, CRGB::Black);
        } else if (p && p->sun) {
            audio::Snap snap;
            audio::getSnap(snap);
            int peak=0;
            for(int b=1;b<8;b++) if(snap.magnitudes[b]>snap.magnitudes[peak]) peak=b;
            sunHz=snap.hz[peak];
            if(snap.hz[peak]>0 && snap.magnitudes[peak]>.001f) {
                float hue=constrain(log2f(snap.hz[peak]/62.5f)/7.f,0.f,1.f)*.79f;
                sunHue+=(hue-sunHue)*(tune.transition?1-expf(-dt*1000/tune.transition):1);
            }
            float power=tune.response(snap.mad);
            // Silence changes the target. Follow it at the same rate in either direction.
            const float responseRate = 1.25f * exp2f((tune.speed - 10) / 43.f);
            sunPower += (power - sunPower) * (1.f - expf(-dt * responseRate));
            // Symmetric coordinates share one radial sample on all five faces.
            static uint8_t index[64];
            static float radius[10];
            static bool mapped=false;
            if (!mapped) {
                for (int i=0;i<64;++i) {
                    int x=abs(2*(i%8)-7)/2, y=abs(2*(i/8)-7)/2;
                    int row=max(x,y);
                    index[i]=row*(row+1)/2+min(x,y);
                    radius[index[i]]=hypotf(x+.5f,y+.5f)/8.f;
                }
                mapped=true;
            }
            const float light=sqrtf(sunPower);
            CRGB palette[10];
            for(int j=0;j<10;++j) {
                const float r=radius[j];
                float disk=constrain((sunPower*.78f-r+.12f)*4.2f,0.f,1.f);
                float v=sunPower>0?constrain((disk-.5f)*tune.contrast*.01f+.5f,0.f,1.f)*light:0;
                float h=sunHue+tune.hue/360.f+.055f*r+.018f*sinf(t*2-r*8);
                CRGB color=CHSV(safeByte((h-floorf(h))*255),safeByte((.80f+.32f*r)*tune.saturation*2.55f),
                    safeByte(v*tune.gain*2.55f*env));
                palette[j]=color;
            }
            for(int i=0;i<min(n,64);++i) {
                const auto& color=palette[index[i]];
                leds[i]=mixAmount==255?color:blend(leds[i],color,mixAmount);
            }
            for(int i=64;i<n;i++) leds[i]=leds[i%64];
            if(txCount>n) fill_solid(leds+n,txCount-n,CRGB::Black);
        } else if (p) {
            // Initialise frame-constant reserved slots; copy per pixel so user vars reset cleanly.
            float baseVars[vm::MAX_VARS] = {0};
            baseVars[vm::VAR_N]          = (float)n;
            baseVars[vm::VAR_PIXELCOUNT] = (float)n;
            baseVars[vm::VAR_T]          = t;
            baseVars[vm::VAR_TIME]       = t;
            baseVars[vm::VAR_PI]         = (float)M_PI;
            baseVars[vm::VAR_TAU]        = (float)(2.0 * M_PI);
            baseVars[vm::VAR_MOTION]     = 0.0f;
            baseVars[vm::VAR_GATE]       = env;
            baseVars[vm::VAR_FADE]       = env;
            const uint8_t varCount = (p->numVars <= vm::MAX_VARS) ? p->numVars : vm::MAX_VARS;

            for (int i = 0; i < n; i++) {
                memcpy(vars, baseVars, varCount * sizeof(float));
                vars[vm::VAR_I]     = (float)i;
                vars[vm::VAR_INDEX] = (float)i;
                vm::RunResult r;
                if (vm::exec(p, vars, r)) {
                    if (r.useRGB) {
                        leds[i] = CRGB(
                            safeByte(r.r * env * 255.0f),
                            safeByte(r.g * env * 255.0f),
                            safeByte(r.b * env * 255.0f));
                    } else {
                        float hh = std::isfinite(r.h) ? (r.h - floorf(r.h)) : 0.0f;
                        if (hh < 0) hh += 1.0f;
                        hh+=tune.hue/360.f;
                        float value=r.v>0?constrain((r.v-.5f)*tune.contrast*.01f+.5f,0.f,1.f):0;
                        CRGB color=CHSV(safeByte((hh-floorf(hh))*255),
                            safeByte(r.s*tune.saturation*2.55f),safeByte(value*tune.gain*env*2.55f));
                        leds[i]=mixAmount==255?color:blend(leds[i],color,mixAmount);
                    }
                } else {
                    leds[i] = CRGB::Black;
                }
            }
            if (txCount > n) {
                fill_solid(leds + n, txCount - n, CRGB::Black);
            }
        } else {
            fill_solid(leds, txCount, CRGB::Black);
        }
        const bool showSun=p && p->sun;
        if (g_progMu) xSemaphoreGive(g_progMu);

        const auto writesBefore=ledFrames;
        if (!g_otaInProgress) showStrip(txCount > n, txCount);
        if (ledFrames!=writesBefore) activeUs+=esp_timer_get_time()-frameStartUs;

        frameCounter++;
        uint32_t afterMs = millis();
        if (afterMs - lastFpsTick >= (unsigned)settings.statsMs) {
            g_fps = (float)frameCounter * 1000.0f / (afterMs - lastFpsTick);
            const uint32_t writes=ledFrames-previousWrites;
            const float activeFps=activeUs?writes*1000000.f/activeUs:0;
            previousWrites=ledFrames;
            activeUs=0;
            if (Serial.availableForWrite() >= 64) {
                Serial.printf("ledFPS=%.1f activeFPS=%.1f pixels=%d bright=%d cap=%d\n",
                              writes*1000.f/(afterMs-lastFpsTick), activeFps,
                              n, settings.brightness, settings.powerCap ? 1 : 0);
                if(showSun) Serial.printf("Bass Sun threshold=%d peak=%d ramp=%d fill=%.2f\n",tune.threshold,tune.peak,tune.ramp,sunPower);
                Serial.printf("cpu=%uMHz heap=%u minHeap=%u uptime=%lus\n",ESP.getCpuFreqMHz(),ESP.getFreeHeap(),ESP.getMinFreeHeap(),(unsigned long)(afterMs/1000));
                Serial.printf("stat: fps=%.1f mad=%.3f rawADC=%d env=%.2f waves=%lu hz=%.0f\n",
                              (float)g_fps, audio::mad(), audio::rawAdc(), env, (unsigned long)cymatic::onsets, showSun?sunHz:cymatic::lastHz);
            }
#ifdef EMBER_C6
            if (settings.micSource == 1 && Serial.availableForWrite() >= 64)
                Serial.printf("I2S blocks=%lu errors=%lu peak L/R=%lu/%lu\n",
                    (unsigned long)audio::blocks, (unsigned long)audio::failures,
                    (unsigned long)audio::leftPeak, (unsigned long)audio::rightPeak);
#endif
            frameCounter = 0;
            lastFpsTick = afterMs;
        }

        // Blocking RMT already yields the CPU during long frames. Carry
        // fractional ticks forward on shorter runs to average 120 Hz.
        static int64_t deadline = 0;
        if (deadline < frameStartUs - 1000) deadline = frameStartUs;
        deadline += 8333;
        const int64_t spare = deadline - esp_timer_get_time();
        if (spare >= 1000) vTaskDelay(pdMS_TO_TICKS(spare / 1000));
        else vTaskDelay(pdMS_TO_TICKS(n >= 400 ? 2 : 1));
    }
}

// ─── Persistence ─────────────────────────────────────────────────────────────
static void loadSettings() {
    if (g_fsMu) xSemaphoreTake(g_fsMu, portMAX_DELAY);
    if (LittleFS.exists("/settings.json")) {
        File f = LittleFS.open("/settings.json", "r");
        if (f) {
            JsonDocument doc;
            if (deserializeJson(doc, f) == DeserializationError::Ok) {
                for (int i=0;i<kShowcaseCount;i++)
                    tunes[i].load(doc["tunes"][kShowcasePatterns[i].name].as<JsonArrayConst>());
                settings.cpuMHz=(doc["cpuMHz"] | 160)==80?80:160;
                settings.statsMs=constrain((doc["statsMs"] | 1000),500,5000);
                settings.mirrorA = doc["mirrorA"] | -1;
                settings.mirrorB = doc["mirrorB"] | -1;
                settings.micSel = doc["micSel"] | -1;
                settings.pixelPin         = doc["pin"]        | settings.pixelPin;
                settings.pixelCount       = doc["count"]      | settings.pixelCount;
                settings.brightness       = doc["brightness"] | settings.brightness;
                strlcpy(settings.hostname, doc["hostname"] | settings.hostname, sizeof(settings.hostname));
                strlcpy(settings.wifiSSID, doc["ssid"]     | settings.wifiSSID, sizeof(settings.wifiSSID));
                strlcpy(settings.wifiPass, doc["pass"]     | settings.wifiPass, sizeof(settings.wifiPass));
                strlcpy(settings.apSSID,   doc["apSSID"]   | settings.apSSID,   sizeof(settings.apSSID));
                settings.micSource        = doc["micSrc"]     | settings.micSource;
                settings.micBCLK          = doc["micBCLK"]    | settings.micBCLK;
                settings.micWS            = doc["micWS"]      | settings.micWS;
                settings.micData          = doc["micData"]    | settings.micData;
                settings.micADCPin        = doc["micADC"]     | settings.micADCPin;
                settings.micGndPin        = doc["micGnd"]     | settings.micGndPin;
                settings.volumeBrightness = doc["volumeBrightness"] | true;
                settings.ringSpeed = constrain((doc["ringSpeed"] | 47),15,150);
                settings.speedBoost = constrain((doc["speedBoost"] | 180),0,300);
                settings.ringWidth = constrain((doc["ringWidth"] | 100),40,200);
                settings.ringGap = constrain((doc["ringGap"] | 720),180,1800);
                settings.ringFade = constrain((doc["ringFade"] | 35),0,100);
                settings.ringRange = constrain((doc["ringRange"] | 6000),500,12000);
                settings.rippleThreshold = constrain((doc["rippleThreshold"] | 1250),100,15000);
                settings.micGain          = doc["micGain"]    | settings.micGain;
                settings.micSmoothing     = doc["micSmooth"]  | settings.micSmoothing;
                settings.audioGateEnabled = doc["gateEn"]     | settings.audioGateEnabled;
                settings.gateThreshold    = doc["gateThresh"] | settings.gateThreshold;
                settings.wifiEnabled = doc["wifiEnabled"] | true;
                settings.portalEnabled = settings.wifiEnabled && (doc["portalEnabled"] | true);
                settings.captive = settings.portalEnabled && (doc["captive"] | true);
                settings.localControl = doc["localControl"] | false;
                settings.powerCap = doc["powerCap"] | true;
                settings.autoCycle        = doc["autoCycle"]  | settings.autoCycle;
                int startup = findShowcaseIndexByName(doc["startup"] | "");
                if (startup >= 0) bootPattern = startup;
                for (JsonVariantConst item : doc["playlist"].as<JsonArrayConst>()) {
                    int idx = findShowcaseIndexByName(item | "");
                    if (idx >= 0) {
                        int seconds = doc["durations"][playlist.size()] | 0;
                        if (seconds>=5 && seconds<=600) durationSec[idx]=seconds;
                        playlist.push_back(idx);
                    }
                }
                settings.cycleSeconds     = doc["cycleSec"]   | settings.cycleSeconds;
            }
            f.close();
        }
    }
    if (g_fsMu) xSemaphoreGive(g_fsMu);

    // Clamp loaded values to valid runtime ranges in case settings.json was edited or corrupted.
    if (!validPin(settings.pixelPin)) settings.pixelPin = 5;
    settings.pixelCount       = constrain(settings.pixelCount, 1, MAX_PIXELS);
    settings.brightness       = constrain(settings.brightness, 0, 255);
    settings.apSSID[sizeof(settings.apSSID)-1]       = '\0';
    settings.micSource        = constrain(settings.micSource, 0, 2);
    for (int* pin : {&settings.mirrorA, &settings.mirrorB}) {
        if (!validPin(*pin) || *pin == settings.pixelPin) *pin = -1;
    }
    if (settings.mirrorA == settings.mirrorB) settings.mirrorB = -1;
    settings.micADCPin        = constrain(settings.micADCPin, 0, 4);
    settings.micGndPin        = constrain(settings.micGndPin, -1, 23);
    settings.micGain          = constrain(settings.micGain, 0.0f, 10.0f);
    settings.micSmoothing     = constrain(settings.micSmoothing, 0.0f, 0.95f);
    settings.gateThreshold    = constrain(settings.gateThreshold, 200, 30000);
    settings.cycleSeconds     = constrain(settings.cycleSeconds, 5, 600);
}

static void saveSettingsStruct(const Settings& s) {
    if (g_fsMu) xSemaphoreTake(g_fsMu, portMAX_DELAY);
    File f = LittleFS.open("/settings.json", "w");
    if (!f) {
        Serial.println("Failed to open /settings.json for write");
        if (g_fsMu) xSemaphoreGive(g_fsMu);
        return;
    }
    JsonDocument doc;
    for (int i=0;i<kShowcaseCount;i++) if(tunes[i].changed)
        tunes[i].write(doc["tunes"][kShowcasePatterns[i].name].to<JsonArray>());
    doc["cpuMHz"]=s.cpuMHz;
    doc["statsMs"]=s.statsMs;
    doc["mirrorA"] = s.mirrorA;
    doc["mirrorB"] = s.mirrorB;
    doc["micSel"] = s.micSel;
    doc["pin"]        = s.pixelPin;
    doc["count"]      = s.pixelCount;
    doc["brightness"] = s.brightness;
    doc["hostname"]   = s.hostname;
    doc["ssid"]       = s.wifiSSID;
    doc["pass"]       = s.wifiPass;
    doc["apSSID"]     = s.apSSID;
    doc["micSrc"]     = s.micSource;
    doc["micBCLK"]    = s.micBCLK;
    doc["micWS"]      = s.micWS;
    doc["micData"]    = s.micData;
    doc["micADC"]     = s.micADCPin;
    doc["micGnd"]     = s.micGndPin;
    doc["volumeBrightness"] = s.volumeBrightness;
    doc["ringSpeed"] = s.ringSpeed;
    doc["speedBoost"] = s.speedBoost;
    doc["ringWidth"] = s.ringWidth;
    doc["ringGap"] = s.ringGap;
    doc["ringFade"] = s.ringFade;
    doc["ringRange"] = s.ringRange;
    doc["rippleThreshold"] = s.rippleThreshold;
    doc["micGain"]    = s.micGain;
    doc["micSmooth"]  = s.micSmoothing;
    doc["gateEn"]     = s.audioGateEnabled;
    doc["gateThresh"] = s.gateThreshold;
    doc["autoCycle"]  = s.autoCycle;
    doc["cycleSec"]   = s.cycleSeconds;
    doc["startup"] = kShowcasePatterns[bootPattern].name;
    doc["wifiEnabled"] = s.wifiEnabled;
    doc["portalEnabled"] = s.portalEnabled;
    doc["captive"] = s.captive;
    doc["localControl"] = s.localControl;
    doc["powerCap"] = s.powerCap;
    for (int idx : playlist) {
        doc["playlist"].add(kShowcasePatterns[idx].name);
        doc["durations"].add(durationSec[idx]);
    }
    serializeJson(doc, f);
    f.close();
    if (g_fsMu) xSemaphoreGive(g_fsMu);
}

static void saveSettings() {
    if (g_stagedReboot) return;
    Settings snap;
    if (g_stateMu) xSemaphoreTake(g_stateMu, portMAX_DELAY);
    if (g_stagedReboot) {
        if (g_stateMu) xSemaphoreGive(g_stateMu);
        return;
    }
    g_settingsDirty = false;
    snap = settings;
    if (g_stateMu) xSemaphoreGive(g_stateMu);
    saveSettingsStruct(snap);
}

static void flushSettingsIfDirty() {
    if (g_stagedReboot || !g_settingsDirty) return;
    Settings snap;
    if (g_stateMu) xSemaphoreTake(g_stateMu, portMAX_DELAY);
    if (g_stagedReboot || !g_settingsDirty) {
        if (g_stateMu) xSemaphoreGive(g_stateMu);
        return;
    }
    g_settingsDirty = false;
    snap = settings;
    if (g_stateMu) xSemaphoreGive(g_stateMu);
    saveSettingsStruct(snap);
}

static void stageRebootWithSettings(const Settings& nextSettings) {
    if (g_stateMu) xSemaphoreTake(g_stateMu, portMAX_DELAY);
    g_stagedSettings = nextSettings;
    g_stagedReboot = true;
    g_settingsDirty = false;
    scheduleReboot(200);
    if (g_stateMu) xSemaphoreGive(g_stateMu);
    saveSettingsStruct(nextSettings);
}

static Settings getSettingsForEdit() {
    if (g_stateMu) xSemaphoreTake(g_stateMu, portMAX_DELAY);
    Settings base = g_stagedReboot ? g_stagedSettings : settings;
    if (g_stateMu) xSemaphoreGive(g_stateMu);
    return base;
}

static void resetSettingsToDefaults() {
    // Stage into a local struct so active renderTask/audioTask buffers stay valid until reboot.
    Settings nextSettings{};
    uint8_t mac4 = 0, mac5 = 0;
    getDeviceMacSuffix(mac4, mac5);
#ifdef EMBER_AUDIO
    snprintf(nextSettings.apSSID, sizeof(nextSettings.apSSID), "Ember-Audio-%02X%02X", mac4, mac5);
    snprintf(nextSettings.hostname, sizeof(nextSettings.hostname), "ember-audio-%02x%02x", mac4, mac5);
#else
    snprintf(nextSettings.apSSID, sizeof(nextSettings.apSSID), "Ember-%02X%02X", mac4, mac5);
#endif
    stageRebootWithSettings(nextSettings);
}

static void markSettingsDirty() {
    if (g_stagedReboot) return;
    if (g_stateMu) xSemaphoreTake(g_stateMu, portMAX_DELAY);
    if (!g_stagedReboot) {
        g_settingsDirty = true;
        g_settingsChangedAtMs = millis();
    }
    if (g_stateMu) xSemaphoreGive(g_stateMu);
}

static void markActiveDirty() {
    g_activeDirty = true;
    g_activeChangedAtMs = millis();
}

static bool isValidPatternName(const String& name) {
    // ESP32 LittleFS max path length is 31 chars: "/patterns/" (10) + name + ".wfl" (4) -> <= 17
    if (name.isEmpty() || name.length() > 17) return false;
    if (name.indexOf('/') >= 0 || name.indexOf('\\') >= 0 || name.indexOf("..") >= 0) return false;
    return true;
}

static void loadPattern(const String& name) {
    if (!isValidPatternName(name)) {
        if (g_stateMu) xSemaphoreTake(g_stateMu, portMAX_DELAY);
        g_lastError = "invalid pattern name";
        if (g_stateMu) xSemaphoreGive(g_stateMu);
        return;
    }
    String path = "/patterns/" + name + ".wfl";
    String src;
    bool found = false;
    if (g_fsMu) xSemaphoreTake(g_fsMu, portMAX_DELAY);
    if (LittleFS.exists(path)) {
        File f = LittleFS.open(path, "r");
        if (f) {
            src = f.readString();
            f.close();
            found = true;
        }
    }
    if (g_fsMu) xSemaphoreGive(g_fsMu);
    if (!found) {
        if (g_stateMu) xSemaphoreTake(g_stateMu, portMAX_DELAY);
        g_lastError = "pattern not found";
        if (g_stateMu) xSemaphoreGive(g_stateMu);
        return;
    }

    String err;
    bool ok = recompile(src, err);
    if (g_stateMu) xSemaphoreTake(g_stateMu, portMAX_DELAY);
    if (ok) {
        g_currentSource = src;
        g_currentName   = name;
        g_lastError     = "";
    } else {
        g_lastError = err;
    }
    if (g_stateMu) xSemaphoreGive(g_stateMu);
}

static void savePattern(const String& name, const String& code) {
    if (!isValidPatternName(name)) return;
    if (g_fsMu) xSemaphoreTake(g_fsMu, portMAX_DELAY);
    if (!LittleFS.exists("/patterns")) LittleFS.mkdir("/patterns");
    String path = "/patterns/" + name + ".wfl";
    File f = LittleFS.open(path, "w");
    if (!f) {
        Serial.printf("Failed to open %s for write\n", path.c_str());
        if (g_fsMu) xSemaphoreGive(g_fsMu);
        return;
    }
    f.print(code);
    f.close();
    if (g_fsMu) xSemaphoreGive(g_fsMu);

    if (g_stateMu) xSemaphoreTake(g_stateMu, portMAX_DELAY);
    g_currentName = name;
    g_currentSource = code;
    if (g_stateMu) xSemaphoreGive(g_stateMu);
}

static void saveActivePattern(const String& name, const String& code) {
    g_activeDirty = false;
    if (g_fsMu) xSemaphoreTake(g_fsMu, portMAX_DELAY);
    File f = LittleFS.open("/active.wfl", "w");
    if (f) {
        f.print(code);
        f.close();
    }
    File fn = LittleFS.open("/active_name.txt", "w");
    if (fn) {
        fn.print(name);
        fn.close();
    }
    if (g_fsMu) xSemaphoreGive(g_fsMu);
}

static void flushActivePatternIfDirty() {
    if (!g_activeDirty) return;
    if (g_stateMu) xSemaphoreTake(g_stateMu, portMAX_DELAY);
    String name = g_currentName;
    String code = g_currentSource;
    if (g_stateMu) xSemaphoreGive(g_stateMu);
    saveActivePattern(name, code);
}

static String patternListJson() {
    JsonDocument doc;
    JsonArray arr = doc.to<JsonArray>();
    if (g_fsMu) xSemaphoreTake(g_fsMu, portMAX_DELAY);
    File root = LittleFS.open("/patterns");
    if (root && root.isDirectory()) {
        File file = root.openNextFile();
        while (file) {
            String name = file.name();
            if (name.endsWith(".wfl")) {
                name = name.substring(0, name.length() - 4);
                arr.add(name);
            }
            file.close();
            file = root.openNextFile();
        }
        root.close();
    }
    if (g_fsMu) xSemaphoreGive(g_fsMu);
    String out;
    serializeJson(doc, out);
    return out;
}

// ─── WebSocket handler ───────────────────────────────────────────────────────
static void pushSensors(bool force = false);

static bool wsHasReadyClient() {
    return ws.count() > 0;
}

static void wsBroadcastText(const String& out) {
    if (!settings.portalEnabled) return;
    if (ws.count() == 0) return;
    ws.textAll(out);
}

static void buildSensorsJson(JsonDocument& doc, bool includeStatus, bool resetMadPeak) {
    doc["type"]       = "sensors";
    doc["fps"]        = (int)roundf(g_fps);
    doc["gate"]       = roundf(g_gateEnvelope * 100.0f) / 100.0f;
    doc["gateActive"] = (bool)g_gateActive;
    if (settings.autoCycle) {
        int32_t interval = cycleIntervalMs();
        int32_t elapsed  = (int32_t)(millis() - g_lastCycleMs);
        int32_t rem      = interval - elapsed;
        if (rem < 0) rem = 0;
        doc["cycleRem"] = rem;
    } else {
        doc["cycleRem"] = -1;
    }
    doc["cycleCount"] = (uint32_t)g_cycleCount;

    if (settings.micSource != 0) {
        audio::Snap s;
        audio::getSnap(s, resetMadPeak);
        doc["vu"]    = roundf(s.vu * 100.0f) / 100.0f;
        doc["peak"]  = roundf(s.peak * 100.0f) / 100.0f;
        doc["pitch"] = roundf(s.pitch * 100.0f) / 100.0f;
        doc["beat"]  = roundf(s.beat * 100.0f) / 100.0f;
        doc["mad"]   = (int)roundf(s.madPeak);
        JsonArray a = doc["bands"].to<JsonArray>();
        for (int i = 0; i < audio::BAND_COUNT; i++) {
            a.add((int)roundf(s.bands[i] * 100.0f));
        }
    } else {
        doc["mad"] = 0;
    }

    if (includeStatus) {
        if (g_stateMu) xSemaphoreTake(g_stateMu, portMAX_DELAY);
        doc["name"]  = g_currentName;
        doc["error"] = !g_lastError.isEmpty() ? g_lastError : g_audioError;
        doc["count"] = settings.pixelCount;
        if (g_stateMu) xSemaphoreGive(g_stateMu);
        doc["pin"]       = settings.pixelPin;
        doc["bright"]    = settings.brightness;
        doc["micSrc"]    = settings.micSource;
        doc["ringSpeed"] = settings.ringSpeed;
    doc["speedBoost"] = settings.speedBoost;
    doc["ringWidth"] = settings.ringWidth;
    doc["ringGap"] = settings.ringGap;
    doc["ringFade"] = settings.ringFade;
    doc["ringRange"] = settings.ringRange;
    doc["rippleThreshold"] = settings.rippleThreshold;
    doc["volumeBrightness"] = settings.volumeBrightness;
    doc["tuneName"]=kShowcasePatterns[g_showcaseIdx].name;
    tunes[g_showcaseIdx].write(doc["tuneValues"].to<JsonArray>());
    doc["micGain"]   = settings.micGain;
        doc["micSmooth"] = settings.micSmoothing;
        doc["gateEn"]    = settings.audioGateEnabled;
        doc["gateThresh"]= settings.gateThreshold;
        doc["autoCycle"] = settings.autoCycle;
        doc["cycleSec"]  = settings.cycleSeconds;
#ifdef EMBER_AUDIO
        doc["audioBuild"] = true;
#else
        doc["audioBuild"] = false;
#endif
    }
}

static void sendStatus(AsyncWebSocketClient* c) {
    JsonDocument resp;
    resp["type"]      = "status";
    if (g_stateMu) xSemaphoreTake(g_stateMu, portMAX_DELAY);
    resp["name"]      = g_currentName;
    resp["error"]     = !g_lastError.isEmpty() ? g_lastError : g_audioError;
    int pxCount       = settings.pixelCount;
    if (g_stateMu) xSemaphoreGive(g_stateMu);
    resp["fps"]       = (float)g_fps;
    resp["count"]     = pxCount;
    resp["pin"]       = settings.pixelPin;
    resp["bright"]    = settings.brightness;
    resp["micSrc"]    = settings.micSource;
#ifdef EMBER_C6
    resp["c6"] = true;
#endif
    resp["micBCLK"]   = settings.micBCLK;
    resp["micWS"]     = settings.micWS;
    resp["micData"]   = settings.micData;
    resp["micADC"]    = settings.micADCPin;
    resp["micGnd"]    = settings.micGndPin;
    resp["ringSpeed"] = settings.ringSpeed;
    resp["speedBoost"] = settings.speedBoost;
    resp["ringWidth"] = settings.ringWidth;
    resp["ringGap"] = settings.ringGap;
    resp["ringFade"] = settings.ringFade;
    resp["ringRange"] = settings.ringRange;
    resp["rippleThreshold"] = settings.rippleThreshold;
    resp["volumeBrightness"] = settings.volumeBrightness;
    resp["tuneName"]=kShowcasePatterns[g_showcaseIdx].name;
    tunes[g_showcaseIdx].write(resp["tuneValues"].to<JsonArray>());
    resp["micGain"]   = settings.micGain;
    resp["micSmooth"] = settings.micSmoothing;
    resp["gateEn"]    = settings.audioGateEnabled;
    resp["gateThresh"]= settings.gateThreshold;
    resp["autoCycle"] = settings.autoCycle;
    resp["cycleSec"]  = settings.cycleSeconds;
    resp["gate"]      = (float)g_gateEnvelope;
    resp["gateActive"]= (bool)g_gateActive;
    resp["mad"]       = (float)audio::mad();
    resp["apSSID"]    = settings.apSSID;
    resp["hostname"]  = settings.hostname;
    resp["wifiSSID"]  = settings.wifiSSID;
    resp["apMode"]    = g_apMode;
#ifdef EMBER_AUDIO
    resp["audioBuild"] = true;
#else
    resp["audioBuild"] = false;
#endif
    String out; serializeJson(resp, out);
    if (c) {
        if (g_wsMu) xSemaphoreTake(g_wsMu, portMAX_DELAY);
        if (c->status() == WS_CONNECTED && !c->queueIsFull()) c->text(out);
        if (g_wsMu) xSemaphoreGive(g_wsMu);
    } else {
        wsBroadcastText(out);
    }
}

static void wsReplyClient(AsyncWebSocketClient* client, const String& out) {
    if (!client) return;
    if (g_wsMu) xSemaphoreTake(g_wsMu, portMAX_DELAY);
    client->text(out);
    if (g_wsMu) xSemaphoreGive(g_wsMu);
}

static void onWsEvent(AsyncWebSocket*, AsyncWebSocketClient* client,
                      AwsEventType type, void* arg, uint8_t* data, size_t len) {
    static constexpr size_t kMaxWsPayload = 4096;
    struct WsFragSlot {
        uint32_t clientId = 0;
        String   buf;
        bool     oversized = false;
    };
    static constexpr size_t kMaxFragClients = 4;
    static WsFragSlot fragSlots[kMaxFragClients];

    auto findOrClaimSlot = [&](uint32_t cid, bool create) -> WsFragSlot* {
        WsFragSlot* emptySlot = nullptr;
        for (size_t i = 0; i < kMaxFragClients; i++) {
            if (fragSlots[i].clientId == cid) return &fragSlots[i];
            if (!emptySlot && fragSlots[i].clientId == 0) emptySlot = &fragSlots[i];
        }
        if (create && emptySlot) {
            emptySlot->clientId = cid;
            emptySlot->buf = "";
            emptySlot->oversized = false;
            return emptySlot;
        }
        return nullptr;
    };

    if (type == WS_EVT_DISCONNECT) {
        if (client) {
            if (WsFragSlot* sl = findOrClaimSlot(client->id(), false)) {
                sl->clientId = 0;
                sl->buf = "";
                sl->oversized = false;
            }
        }
        return;
    }
    if (type == WS_EVT_CONNECT) {
        if (g_stateMu) xSemaphoreTake(g_stateMu, portMAX_DELAY);
        String name = g_currentName;
        String src  = g_currentSource;
        String err  = !g_lastError.isEmpty() ? g_lastError : g_audioError;
        if (g_stateMu) xSemaphoreGive(g_stateMu);

        sendStatus(client);
        // Also send current pattern code so the editor populates immediately
        JsonDocument loaded;
        loaded["type"]  = "loaded";
        loaded["name"]  = name;
        loaded["code"]  = src;
        loaded["error"] = err;
        String out; serializeJson(loaded, out);
        wsReplyClient(client, out);
        return;
    }
    if (type != WS_EVT_DATA || !arg || !client) return;

    AwsFrameInfo* info = (AwsFrameInfo*)arg;
    String msg;
    if (info->final && info->index == 0 && info->len == len) {
        if (info->len > kMaxWsPayload) {
            wsReplyClient(client, "{\"type\":\"compile\",\"success\":false,\"error\":\"payload too large\"}");
            return;
        }
        if (info->opcode != WS_TEXT) return;
        msg = String((const char*)data, len);
    } else {
        WsFragSlot* sl = findOrClaimSlot(client->id(), info->num == 0 && info->index == 0);
        if (!sl) return;
        if (info->num == 0 && info->index == 0) {
            sl->buf = "";
            sl->oversized = (info->len > kMaxWsPayload);
            if (sl->oversized) {
                wsReplyClient(client, "{\"type\":\"compile\",\"success\":false,\"error\":\"payload too large\"}");
                return;
            }
            if (info->opcode != WS_TEXT) {
                sl->clientId = 0;
                return;
            }
            sl->buf.reserve(info->len);
        } else {
            if (sl->oversized) {
                if (info->final && (info->index + len) >= info->len) {
                    sl->clientId = 0;
                    sl->oversized = false;
                }
                return;
            }
            if (info->num > 0 && info->index == 0 && info->opcode != WS_CONTINUATION && info->opcode != WS_TEXT) {
                sl->clientId = 0;
                sl->buf = "";
                return;
            }
        }
        if (sl->buf.length() + len > kMaxWsPayload) {
            sl->oversized = true;
            sl->buf = "";
            wsReplyClient(client, "{\"type\":\"compile\",\"success\":false,\"error\":\"payload too large\"}");
            if (info->final && (info->index + len) >= info->len) {
                sl->clientId = 0;
                sl->oversized = false;
            }
            return;
        }
        sl->buf.concat((const char*)data, len);
        if (!info->final || (info->index + len) < info->len) return;
        msg = std::move(sl->buf);
        sl->buf = "";
        sl->clientId = 0;
    }

    JsonDocument doc;
    if (deserializeJson(doc, msg)) return;
    String action = doc["action"] | "";

    if (action == "live") {
        String code = doc["code"] | "";
        String err;
        bool ok = recompile(code, err);
        String curName;
        if (g_stateMu) xSemaphoreTake(g_stateMu, portMAX_DELAY);
        if (ok) {
            g_currentSource = code;
            if (doc["name"].is<const char*>()) {
                String n = doc["name"].as<const char*>();
                if (!n.isEmpty() && n.length() <= 32) g_currentName = n;
            }
            g_lastError = "";
        } else {
            g_lastError = err;
        }
        curName = g_currentName;
        int matchIdx = findShowcaseIndexByName(curName);
        if (matchIdx >= 0) {
            g_showcaseIdx = matchIdx;
        }
        g_lastCycleMs = millis();
        if (g_stateMu) xSemaphoreGive(g_stateMu);
        if (ok) markActiveDirty();
        Serial.printf("[net] live name=\"%s\" ok=%d\n", curName.c_str(), ok ? 1 : 0);

        JsonDocument resp;
        resp["type"]    = "compile";
        resp["success"] = ok;
        resp["name"]    = curName;
        resp["error"]   = err;
        String out; serializeJson(resp, out);
        wsReplyClient(client, out);
    }
    else if (action == "save") {
        String name = doc["name"] | "Untitled";
        String code = doc["code"] | "";
        if (!isValidPatternName(name)) {
            wsReplyClient(client, "{\"type\":\"compile\",\"success\":false,\"error\":\"name must be 1..17 chars without / or ..\"}");
            return;
        }
        String err;
        bool ok = recompile(code, err);
        String curName;
        if (ok) {
            savePattern(name, code);
            saveActivePattern(name, code);
        }
        if (g_stateMu) xSemaphoreTake(g_stateMu, portMAX_DELAY);
        g_lastError = err;
        curName = g_currentName;
        int matchIdx = findShowcaseIndexByName(curName);
        if (matchIdx >= 0) {
            g_showcaseIdx = matchIdx;
        }
        g_lastCycleMs = millis();
        if (g_stateMu) xSemaphoreGive(g_stateMu);
        g_broadcastPatterns = true;

        JsonDocument resp;
        resp["type"]    = "compile";
        resp["success"] = ok;
        resp["name"]    = curName;
        resp["error"]   = err;
        String out; serializeJson(resp, out);
        wsReplyClient(client, out);
    }
    else if (action == "load") {
        String name = doc["name"] | "";
        loadPattern(name);
        if (g_stateMu) xSemaphoreTake(g_stateMu, portMAX_DELAY);
        String curName = g_currentName;
        String curSrc  = g_currentSource;
        String err     = g_lastError;
        int matchIdx   = findShowcaseIndexByName(curName);
        if (matchIdx >= 0) {
            g_showcaseIdx = matchIdx;
        }
        g_lastCycleMs = millis();
        if (g_stateMu) xSemaphoreGive(g_stateMu);
        if (err.isEmpty()) {
            saveActivePattern(curName, curSrc);
        }
        JsonDocument resp;
        resp["type"]  = "loaded";
        resp["name"]  = curName;
        resp["code"]  = curSrc;
        resp["error"] = err;
        String out; serializeJson(resp, out);
        wsReplyClient(client, out);
    }
    else if (action == "delete") {
        String name = doc["name"] | "";
        if (isValidPatternName(name)) {
            String path = "/patterns/" + name + ".wfl";
            if (g_fsMu) xSemaphoreTake(g_fsMu, portMAX_DELAY);
            if (LittleFS.exists(path)) LittleFS.remove(path);
            if (g_fsMu) xSemaphoreGive(g_fsMu);
        }
        g_broadcastPatterns = true;
    }
    else if (action == "brightness") {
        settings.brightness = constrain(doc["value"] | 128, 0, 255);
        markSettingsDirty();
        g_broadcastStatus = true;
    }
    else if (action == "gateSet") {
        if (doc["enabled"].is<bool>()) settings.audioGateEnabled = doc["enabled"].as<bool>();
        if (doc["thresh"].is<int>())   settings.gateThreshold = constrain(doc["thresh"].as<int>(), 200, 30000);
        if (doc["autoCycle"].is<bool>()) {
            bool prevAuto = settings.autoCycle;
            settings.autoCycle = doc["autoCycle"].as<bool>();
            if (settings.autoCycle && !prevAuto) g_lastCycleMs = millis();
        }
        if (doc["cycleSec"].is<int>()) {
            settings.cycleSeconds = constrain(doc["cycleSec"].as<int>(), 5, 600);
        }
        markSettingsDirty();
        g_broadcastStatus = true;
    }
    else if (action == "count") {
        int n = constrain(doc["value"] | 30, 1, MAX_PIXELS);
        bool changed = false;
        if (g_stateMu) xSemaphoreTake(g_stateMu, portMAX_DELAY);
        int prevN = settings.pixelCount;
        if (n != prevN) {
            settings.pixelCount = n;
            if (g_stagedReboot) g_stagedSettings.pixelCount = n;
            if (n < prevN && prevN > g_clearTailTo) {
                g_clearTailTo = prevN;
            }
            changed = true;
        }
        if (g_stateMu) xSemaphoreGive(g_stateMu);
        if (changed) {
            markSettingsDirty();
            g_broadcastStatus = true;
        }
    }
    else if (action == "pin") {
        Settings nextSettings = getSettingsForEdit();
        int p = doc["value"] | 5;
        bool ok = validPin(p);
        if (ok && p != nextSettings.pixelPin) {
            flushActivePatternIfDirty();
            nextSettings.pixelPin = p;
            stageRebootWithSettings(nextSettings);
            wsReplyClient(client, "{\"type\":\"reboot\"}");
        }
    }
    else if (action == "micSrc") {
        Settings nextSettings = getSettingsForEdit();
        int s = doc["value"] | 0;
        if (s >= 0 && s <= 2 && s != nextSettings.micSource) {
            flushActivePatternIfDirty();
            nextSettings.micSource = s;
            stageRebootWithSettings(nextSettings);
            wsReplyClient(client, "{\"type\":\"reboot\"}");
        }
    }
    else if (action == "micPins") {
        Settings nextSettings = getSettingsForEdit();
        bool dirty = false;
        if (doc["src"].is<int>())  { int v = doc["src"];  if (v >= 0 && v <= 2)   { nextSettings.micSource = v; dirty = true; } }
        if (doc["bclk"].is<int>()) { int v = doc["bclk"]; if (validPin(v)) { nextSettings.micBCLK   = v; dirty = true; } }
        if (doc["ws"]  .is<int>()) { int v = doc["ws"];   if (validPin(v)) { nextSettings.micWS     = v; dirty = true; } }
        if (doc["data"].is<int>()) { int v = doc["data"]; if (validPin(v)) { nextSettings.micData   = v; dirty = true; } }
        if (doc["adc"] .is<int>()) { int v = doc["adc"];  if (v >= 0 && v <= 4)  { nextSettings.micADCPin = v; dirty = true; } }
        if (doc["gnd"] .is<int>()) { int v = doc["gnd"];  if (v == -1 || validPin(v)){ nextSettings.micGndPin = v; dirty = true; } }
        if (dirty) {
            flushActivePatternIfDirty();
            stageRebootWithSettings(nextSettings);
            wsReplyClient(client, "{\"type\":\"reboot\"}");
        }
    }
    else if (action == "wifiSet") {
        Settings nextSettings = getSettingsForEdit();
        if (doc["apSSID"].is<const char*>()) {
            char tmp[33];
            strlcpy(tmp, doc["apSSID"], sizeof(tmp));
            strlcpy(nextSettings.apSSID, tmp, sizeof(nextSettings.apSSID));
        }
        if (doc["hostname"].is<const char*>()) {
            const char* hn = doc["hostname"];
            if (hn[0] != '\0') strlcpy(nextSettings.hostname, hn, sizeof(nextSettings.hostname));
        }
#ifdef EMBER_AUDIO
        // Audio build stays AP-only.
        nextSettings.wifiSSID[0] = '\0';
        nextSettings.wifiPass[0] = '\0';
#else
        bool ssidChanged = false;
        if (doc["ssid"].is<const char*>()) {
            ssidChanged = strcmp(nextSettings.wifiSSID, doc["ssid"]) != 0;
            strlcpy(nextSettings.wifiSSID, doc["ssid"], sizeof(nextSettings.wifiSSID));
        }
        bool clearPass = doc["clearPass"] | false;
        if (nextSettings.wifiSSID[0] == '\0' || clearPass) {
            nextSettings.wifiPass[0] = '\0';
        } else if (doc["pass"].is<const char*>()) {
            const char* p = doc["pass"];
            if (ssidChanged || p[0] != '\0') {
                strlcpy(nextSettings.wifiPass, p, sizeof(nextSettings.wifiPass));
            }
        }
#endif
        flushActivePatternIfDirty();
        stageRebootWithSettings(nextSettings);
        wsReplyClient(client, "{\"type\":\"reboot\"}");
    }
    else if (action == "resetSettings") {
        flushActivePatternIfDirty();
        resetSettingsToDefaults();
        wsReplyClient(client, "{\"type\":\"reboot\"}");
    }
    else if (action == "ringSpeed") {
        settings.ringSpeed = constrain((doc["value"] | 47),15,150);
        markSettingsDirty();
        g_broadcastStatus = true;
    }
    else if (action == "speedBoost") {
        settings.speedBoost = constrain((doc["value"] | 180),0,300);
        markSettingsDirty();
        g_broadcastStatus = true;
    }
    else if (action == "ringWidth") {
        settings.ringWidth = constrain((doc["value"] | 100),40,200);
        markSettingsDirty();
        g_broadcastStatus = true;
    }
    else if (action == "ringGap") {
        settings.ringGap = constrain((doc["value"] | 720),180,1800);
        markSettingsDirty();
        g_broadcastStatus = true;
    }
    else if (action == "ringFade") {
        settings.ringFade = constrain((doc["value"] | 35),0,100);
        markSettingsDirty();
        g_broadcastStatus = true;
    }
    else if (action == "ringRange") {
        settings.ringRange = constrain((doc["value"] | 6000),500,12000);
        markSettingsDirty();
        g_broadcastStatus = true;
    }
    else if (action == "rippleThreshold") {
        settings.rippleThreshold = constrain((doc["value"] | 1250),100,15000);
        markSettingsDirty();
        g_broadcastStatus = true;
    }
    else if (action == "volumeBrightness") {
        settings.volumeBrightness = doc["value"].as<bool>();
        markSettingsDirty();
        g_broadcastStatus = true;
    }
    else if (action=="tune") {
        int idx=findShowcaseIndexByName(doc["name"] | "");
        if (idx>=0) {
            if(g_stateMu) xSemaphoreTake(g_stateMu,portMAX_DELAY);
            tunes[idx].load(doc["values"].as<JsonArrayConst>());
            if(g_stateMu) xSemaphoreGive(g_stateMu);
            markSettingsDirty();
            g_broadcastStatus=true;
        }
    }
    else if (action == "micGain") {
        float g = doc["value"] | 1.0f;
        if (g < 0.0f)  g = 0.0f;
        if (g > 10.0f) g = 10.0f;
        settings.micGain = g;
        markSettingsDirty();
        g_broadcastStatus = true;
    }
    else if (action == "micSmooth") {
        float s = doc["value"] | 0.6f;
        if (s < 0.0f)  s = 0.0f;
        if (s > 0.95f) s = 0.95f;
        settings.micSmoothing = s;
        markSettingsDirty();
        g_broadcastStatus = true;
    }
    else if (action == "ping") {
        sendStatus(client);
    }
    else if (action == "poll") {
        g_forceSensorPush = true;
    }
}

// ─── OTA Update Page HTML ────────────────────────────────────────────────────
#ifdef EMBER_AUDIO
#define EMBER_OTA_TITLE "Ember-Audio OTA Update"
#else
#define EMBER_OTA_TITLE "Ember OTA Update"
#endif

static const char UPDATE_HTML[] PROGMEM = R"rawliteral(<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8">
  <title>)rawliteral" EMBER_OTA_TITLE R"rawliteral(</title>
  <meta name="viewport" content="width=device-width, initial-scale=1">)rawliteral" R"rawliteral(
  <style>
    body { background: #0b0d12; color: #e6e9f2; font-family: -apple-system, "Segoe UI", system-ui, sans-serif; padding: 24px; display: flex; justify-content: center; }
    .box { width: 100%; max-width: 420px; background: #141821; border: 1px solid #232938; border-radius: 12px; padding: 24px; }
    h2 { margin: 0 0 12px; background: linear-gradient(135deg, #7c9cff, #ff6d9c); -webkit-background-clip: text; background-clip: text; color: transparent; }
    input[type=file] { margin: 16px 0; width: 100%; color: #8893a8; }
    button { background: linear-gradient(135deg, #7c9cff, #ff6d9c); color: #fff; font-weight: 600; border: none; padding: 12px; width: 100%; border-radius: 8px; cursor: pointer; font-size: 14px; }
    #prg { width: 100%; height: 14px; background: #1a1f2b; border-radius: 7px; overflow: hidden; margin-top: 16px; display: none; border: 1px solid #232938; }
    #bar { width: 0%; height: 100%; background: linear-gradient(90deg, #7c9cff, #46d39a); transition: width 0.1s; }
    a { color: #7c9cff; text-decoration: none; font-size: 13px; display: inline-block; margin-bottom: 12px; }
  </style>
</head>
<body>
  <div class="box">
    <a href="/">&larr; Back to Ember Studio</a>
    <h2>OTA Firmware Update</h2>
    <p style="font-size:0.9em; color:#8893a8;">Select a compiled <code>firmware.bin</code> file to flash over Wi-Fi.</p>
    <form method='POST' action='/update' enctype='multipart/form-data' id='uploadForm'>
      <input type='file' name='update' id='fileInput' accept='.bin' required>
      <button type='submit' id='subBtn'>Flash Firmware</button>
    </form>
    <div id="prg"><div id="bar"></div></div>
    <p id="msg" style="margin-top:12px; font-size:0.85em; text-align:center; color:#8893a8;"></p>
  </div>
  <script>
    const form = document.getElementById('uploadForm');
    form.onsubmit = e => {
      e.preventDefault();
      const file = document.getElementById('fileInput').files[0];
      if (!file) return;
      const xhr = new XMLHttpRequest();
      xhr.open('POST', '/update', true);
      document.getElementById('prg').style.display = 'block';
      document.getElementById('subBtn').disabled = true;
      document.getElementById('msg').innerText = 'Uploading and flashing...';
      xhr.upload.onprogress = ev => {
        if (ev.lengthComputable) {
          const pct = Math.round((ev.loaded / ev.total) * 100);
          document.getElementById('bar').style.width = pct + '%';
        }
      };
      xhr.onload = () => {
        if (xhr.status == 200) {
          document.getElementById('msg').innerText = 'Update successful! Rebooting ESP32...';
          setTimeout(() => location.href = '/', 6000);
        } else {
          document.getElementById('msg').innerText = 'Update Failed: ' + xhr.responseText;
          document.getElementById('subBtn').disabled = false;
        }
      };
      const fd = new FormData();
      fd.append('update', file);
      xhr.send(fd);
    };
  </script>
</body>
</html>)rawliteral";

// ─── Wi-Fi & OTA ─────────────────────────────────────────────────────────────
static bool mdnsHostnameTaken(const char* name) {
    IPAddress addr = MDNS.queryHost(name, 2000);
    if (!addr) return false;
    if (WiFi.status() == WL_CONNECTED) return addr != WiFi.localIP();
    return addr != WiFi.softAPIP();
}

static void setupMDNS() {
    delay(300);

    if (!g_apMode && strcmp(settings.hostname, "ember") == 0 && mdnsHostnameTaken("ember")) {
        uint8_t mac4 = 0, mac5 = 0;
        getDeviceMacSuffix(mac4, mac5);
        snprintf(settings.hostname, sizeof(settings.hostname), "ember-%02x%02x", mac4, mac5);
        Serial.printf("mDNS: ember.local taken, using %s.local\n", settings.hostname);
        saveSettings();
    }

    if (!g_apMode && WiFi.status() == WL_CONNECTED) {
        WiFi.setHostname(settings.hostname);
    }

    if (MDNS.begin(settings.hostname)) {
        MDNS.addService("http", "tcp", 80);
        Serial.printf("mDNS: %s.local\n", settings.hostname);
    } else {
        Serial.printf("mDNS: failed to start for %s\n", settings.hostname);
    }

    ArduinoOTA.setHostname(settings.hostname);
    ArduinoOTA.setPort(3232);
    ArduinoOTA.onStart([]() {
        g_otaUploadSeen = true;
        g_otaUploadFinished = false;
        beginOtaDrain();
    });
    ArduinoOTA.onProgress([](unsigned int, unsigned int) {
        g_otaLastActivityMs = millis();
    });
    ArduinoOTA.onEnd([]() {
        g_otaUploadFinished = true;
        g_otaUploadSeen = false;
        g_otaInProgress = false;
    });
    ArduinoOTA.onError([](ota_error_t) {
        g_otaUploadFinished = false;
        g_otaUploadSeen = false;
        g_otaInProgress = false;
    });
    ArduinoOTA.begin();
}

// Channel 0 is rejected by esp_wifi_set_config on this core, so use the
// driver's own soft-AP default (6) instead of the old forced channel 1.
static bool startSoftApOnce(const char* ssid) {
    const IPAddress ip(192, 168, 4, 1);
    WiFi.persistent(false);
    WiFi.mode(WIFI_OFF);
    delay(100);
    WiFi.mode(WIFI_AP);
    delay(100);
    WiFi.setSleep(false);
    esp_wifi_set_ps(WIFI_PS_NONE);
    WiFi.setTxPower(WIFI_POWER_19_5dBm);
    WiFi.softAPConfig(ip, ip, IPAddress(255, 255, 255, 0));
    return WiFi.softAP(ssid, "ember123", 6, 0, 4);
}

// Captive-portal async DNS responder accepting EDNS0 (ARCount >= 0) queries immediately inside lwIP RX context.
static void handleCaptiveDnsPacket(AsyncUDPPacket& packet) {
    const uint8_t* pkt = packet.data();
    size_t r = packet.length();
    if (!pkt || r < 12 || r > 512) return;

    uint16_t flags   = ((uint16_t)pkt[2] << 8) | pkt[3];
    uint16_t qdCount = ((uint16_t)pkt[4] << 8) | pkt[5];
    // Only handle standard queries (QR=0, OPCODE=0) with at least one question; allow ARCount >= 0 (EDNS0 OPT).
    if ((flags & 0xF800) != 0 || qdCount == 0) return;

    size_t pos = 12;
    bool terminated = false;
    while (pos < r) {
        uint8_t labLen = pkt[pos++];
        if (labLen == 0) {
            terminated = true;
            break;
        }
        if ((labLen & 0xC0) != 0 || pos + labLen > r) return;
        pos += labLen;
    }
    if (!terminated || pos + 4 > r) return;

    size_t qEnd = pos + 4;
    if (qEnd > 512 - 16) return;

    uint16_t qType  = ((uint16_t)pkt[pos] << 8) | pkt[pos + 1];
    uint16_t qClass = ((uint16_t)pkt[pos + 2] << 8) | pkt[pos + 3];

    uint8_t resp[512];
    memcpy(resp, pkt, qEnd);
    uint16_t rFlags = 0x8400 | (flags & 0x0100); // QR=1, AA=1, copy RD, RCODE=0
    resp[2]  = (uint8_t)(rFlags >> 8);
    resp[3]  = (uint8_t)(rFlags & 0xFF);
    resp[4]  = 0; resp[5]  = 1; // QDCOUNT = 1
    resp[8]  = 0; resp[9]  = 0; // NSCOUNT = 0
    resp[10] = 0; resp[11] = 0; // ARCOUNT = 0

    size_t respLen = qEnd;
    if ((qClass == 1 || qClass == 255) && (qType == 1 || qType == 255)) {
        resp[6] = 0; resp[7] = 1; // ANCOUNT = 1
        uint8_t ans[16] = {
            0xC0, 0x0C,             // Name pointer to Question (offset 12)
            0x00, 0x01,             // TYPE = A
            0x00, 0x01,             // CLASS = IN
            0x00, 0x00, 0x00, 0x3C, // TTL = 60s
            0x00, 0x04,             // RDLENGTH = 4
            g_apIp[0], g_apIp[1], g_apIp[2], g_apIp[3]
        };
        memcpy(resp + qEnd, ans, sizeof(ans));
        respLen = qEnd + sizeof(ans);
    } else {
        // Answer AAAA/HTTPS/SVCB with clean NOERROR NODATA so clients immediately fall back to IPv4 A.
        resp[6] = 0; resp[7] = 0;
    }

    packet.write(resp, respLen);
}

static bool bringUpAp(const char* ssid) {
    bool apOk = startSoftApOnce(ssid);
    if (!apOk) {
        Serial.println("AP start failed, retrying");
        apOk = startSoftApOnce(ssid);
    }
    g_apIp = WiFi.softAPIP();
    g_dnsUdp.close();
    g_dnsStarted = settings.captive && g_dnsUdp.listen(53);
    if (g_dnsStarted) {
        g_dnsUdp.onPacket(handleCaptiveDnsPacket);
    }
    Serial.printf("AP up ssid=%s IP=%s ok=%d dns=%d ch=%d\n",
                  ssid,
                  g_apIp.toString().c_str(),
                  (int)apOk,
                  (int)g_dnsStarted,
                  WiFi.channel());
    return apOk;
}

static void setupWiFi() {
    g_apMode = false;
    uint8_t mac4 = 0, mac5 = 0;
    getDeviceMacSuffix(mac4, mac5);

#ifdef EMBER_AUDIO
    bool credsDirty = false;
    if (settings.apSSID[0] == '\0') {
        snprintf(settings.apSSID, sizeof(settings.apSSID), "Ember-Audio-%02X%02X", mac4, mac5);
        credsDirty = true;
    }
    if (settings.hostname[0] == '\0') {
        snprintf(settings.hostname, sizeof(settings.hostname), "ember-audio-%02x%02x", mac4, mac5);
        credsDirty = true;
    }
    if (settings.wifiSSID[0] != '\0' || settings.wifiPass[0] != '\0') {
        settings.wifiSSID[0] = '\0';
        settings.wifiPass[0] = '\0';
        credsDirty = true;
    }
    if (credsDirty) saveSettings();
    g_apMode = true;
    bringUpAp(settings.apSSID);
    return;
#else
    if (strlen(settings.apSSID) == 0) {
        snprintf(settings.apSSID, sizeof(settings.apSSID), "Ember-%02X%02X", mac4, mac5);
        saveSettings();
    }

    if (strlen(settings.wifiSSID) > 0 && strcmp(settings.wifiSSID, "Home Wi-Fi") != 0) {
        WiFi.persistent(false);
        WiFi.mode(WIFI_STA);
        WiFi.setHostname(settings.hostname);

        Serial.printf("Connecting to %s (3 attempts max)...\n", settings.wifiSSID);
        for (int attempt = 1; attempt <= 3; attempt++) {
            Serial.printf("Attempt %d...\n", attempt);
            WiFi.begin(settings.wifiSSID, settings.wifiPass);
            unsigned long start = millis();
            while (WiFi.status() != WL_CONNECTED && (millis() - start < 7000)) delay(100);
            if (WiFi.status() == WL_CONNECTED) {
                Serial.print("STA "); Serial.println(WiFi.localIP());
                return;
            }
            if (attempt == 1) {
                int n = WiFi.scanNetworks(false, false);
                Serial.printf("WiFi scan: %d AP(s) found\n", n);
                bool targetSeen = false;
                for (int i = 0; i < n; i++) {
                    String s = WiFi.SSID(i);
                    Serial.printf("  [%d] %s (rssi=%d, ch=%d)\n", i + 1, s.c_str(), WiFi.RSSI(i), WiFi.channel(i));
                    if (s == settings.wifiSSID) targetSeen = true;
                }
                if (!targetSeen) {
                    Serial.printf("Target SSID '%s' not seen in 2.4GHz scan.\n", settings.wifiSSID);
                }
                WiFi.scanDelete();
            }
        }
        Serial.println("Connection failed. Falling back to AP mode.");
    }
    g_apMode = true;
    bringUpAp(settings.apSSID);
#endif
}

static void sendPortalRedirect(AsyncWebServerRequest* request) {
    AsyncWebServerResponse* response = request->beginResponse(
        302,
        "text/html",
        "<!doctype html><html><head><meta http-equiv=\"refresh\" content=\"0;url=http://192.168.4.1/\"></head>"
        "<body>Redirecting to <a href=\"http://192.168.4.1/\">Ember Studio</a>...</body></html>"
    );
    response->addHeader("Location", "http://192.168.4.1/");
    response->addHeader("Cache-Control", "no-cache, no-store, must-revalidate");
    response->addHeader("Pragma", "no-cache");
    response->addHeader("Expires", "-1");
    response->addHeader("Connection", "close");
    request->send(response);
}

class CaptiveRequestHandler : public AsyncWebHandler {
public:
    CaptiveRequestHandler() {}
    virtual ~CaptiveRequestHandler() {}

#ifdef EMBER_C6
    bool canHandle(AsyncWebServerRequest *request) const override {
#else
    bool canHandle(AsyncWebServerRequest *request) override {
#endif
        String host = request->host();
        int colonIndex = host.indexOf(':');
        if (colonIndex != -1) {
            host = host.substring(0, colonIndex);
        }
        host.toLowerCase();
        String hn = String(settings.hostname);
        hn.toLowerCase();
        if (host != "192.168.4.1" && host != "ember-audio.local" && host != "ember.local" && host != hn + ".local") {
            return true;
        }
        return false;
    }

    void handleRequest(AsyncWebServerRequest *request) override {
        sendPortalRedirect(request);
    }
};

// ─── Setup ───────────────────────────────────────────────────────────────────
static void startPortal() {
    ws.onEvent(onWsEvent);
    server.addHandler(&ws);
    if (settings.captive && g_apMode) {
        server.addHandler(new CaptiveRequestHandler());
        const char* probes[] = {
            "/generate_204", "/gen_204", "/mobile/status.php",
            "/hotspot-detect.html", "/library/test/success.html",
            "/ncsi.txt", "/connecttest.txt", "/redirect", "/fwlink",
            "/success.txt", "/canonical.html", "/kindle-wifi/wifiredirect.html",
            "/check_network_status.txt", "/connectivity-check.html", "/connectivity-check.txt"
        };
        for (const char* path : probes) {
            server.on(path, HTTP_ANY, [](AsyncWebServerRequest* r) { sendPortalRedirect(r); });
        }
    }

    server.on("/", HTTP_GET, [](AsyncWebServerRequest* r) {
        r->send(LittleFS, "/index.html", "text/html");
    });
    server.on("/manual.html", HTTP_GET, [](AsyncWebServerRequest* r) {
        if (LittleFS.exists("/manual.html") || LittleFS.exists("/manual.html.gz"))
            r->send(LittleFS, "/manual.html", "text/html");
        else
            r->redirect("/");
    });
    server.on("/favicon.ico", HTTP_GET, [](AsyncWebServerRequest* r) {
        r->send(204);
    });
    server.on("/demo.json", HTTP_GET, [](AsyncWebServerRequest* r) {
        if (LittleFS.exists("/demo.json") || LittleFS.exists("/demo.json.gz"))
            r->send(LittleFS, "/demo.json", "application/json");
        else
            r->send(200, "application/json", "[]");
    });
    server.on("/api/patterns", HTTP_GET, [](AsyncWebServerRequest* r) {
        AsyncWebServerResponse* resp = r->beginResponse(200, "application/json", patternListJson());
        resp->addHeader("Access-Control-Allow-Origin", "*");
        r->send(resp);
    });
    server.on("/api/patterns", HTTP_OPTIONS, [](AsyncWebServerRequest* r) {
        AsyncWebServerResponse* resp = r->beginResponse(204);
        resp->addHeader("Access-Control-Allow-Origin", "*");
        r->send(resp);
    });
    server.on("/api/discover", HTTP_GET, [](AsyncWebServerRequest* r) {
        JsonDocument doc;
        doc["device"]       = "ember";
        doc["hostname"]     = settings.hostname;
        doc["ip"]           = g_apMode ? WiFi.softAPIP().toString() : WiFi.localIP().toString();
        doc["apMode"]       = g_apMode;
        doc["localControl"] = settings.localControl;
        doc["powerCap"]     = settings.powerCap;
        doc["bright"]          = settings.brightness;
        doc["brownoutLockout"] = g_brownoutLockout;
        doc["maxBright"]       = g_brownoutLockout ? 0 : 255;
        doc["maxBrightPct"]    = g_brownoutLockout ? 0 : 100;
        doc["brownouts"]       = g_brownoutCount;
        doc["resetReason"]     = resetReasonLabel(g_lastResetReason);
        doc["count"]           = settings.pixelCount;
        if (g_stateMu) xSemaphoreTake(g_stateMu, portMAX_DELAY);
        doc["name"]         = g_currentName;
        if (g_stateMu) xSemaphoreGive(g_stateMu);
        String out;
        serializeJson(doc, out);
        AsyncWebServerResponse* resp = r->beginResponse(200, "application/json", out);
        resp->addHeader("Access-Control-Allow-Origin", "*");
        resp->addHeader("Cache-Control", "no-store");
        r->send(resp);
    });
    server.on("/api/discover", HTTP_OPTIONS, [](AsyncWebServerRequest* r) {
        AsyncWebServerResponse* resp = r->beginResponse(204);
        resp->addHeader("Access-Control-Allow-Origin", "*");
        r->send(resp);
    });
    // DeafDoorbell-style HTTP polling & control fallbacks so CaptivePortalLogin WebViews stay live even without WS.
    server.on("/api/sensors", HTTP_GET, [](AsyncWebServerRequest* r) {
        JsonDocument doc;
        buildSensorsJson(doc, true, true);
        String out;
        serializeJson(doc, out);
        AsyncWebServerResponse* resp = r->beginResponse(200, "application/json", out);
        resp->addHeader("Access-Control-Allow-Origin", "*");
        resp->addHeader("Cache-Control", "no-cache, no-store, must-revalidate");
        r->send(resp);
    });
    server.on("/api/active", HTTP_GET, [](AsyncWebServerRequest* r) {
        JsonDocument doc;
        if (g_stateMu) xSemaphoreTake(g_stateMu, portMAX_DELAY);
        doc["name"]  = g_currentName;
        doc["code"]  = g_currentSource;
        doc["error"] = g_lastError;
        if (g_stateMu) xSemaphoreGive(g_stateMu);
        doc["bright"] = settings.brightness;
        doc["count"]  = settings.pixelCount;
        String out;
        serializeJson(doc, out);
        AsyncWebServerResponse* resp = r->beginResponse(200, "application/json", out);
        resp->addHeader("Access-Control-Allow-Origin", "*");
        resp->addHeader("Cache-Control", "no-cache, no-store, must-revalidate");
        r->send(resp);
    });
    server.on("/api/gate", HTTP_ANY, [](AsyncWebServerRequest* r) {
        if (r->hasParam("enabled")) {
            String v = r->getParam("enabled")->value();
            settings.audioGateEnabled = (v == "1" || v == "true");
        }
        if (r->hasParam("thresh")) {
            settings.gateThreshold = constrain(r->getParam("thresh")->value().toInt(), 200, 30000);
        }
        if (r->hasParam("autoCycle")) {
            String v = r->getParam("autoCycle")->value();
            bool prevAuto = settings.autoCycle;
            settings.autoCycle = (v == "1" || v == "true");
            if (settings.autoCycle && !prevAuto) g_lastCycleMs = millis();
        }
        if (r->hasParam("cycleSec")) {
            settings.cycleSeconds = constrain(r->getParam("cycleSec")->value().toInt(), 5, 600);
        }
        markSettingsDirty();
        g_broadcastStatus = true;
        JsonDocument doc;
        doc["ok"]        = true;
        doc["autoCycle"] = settings.autoCycle;
        doc["cycleSec"]  = settings.cycleSeconds;
        doc["gateEn"]    = settings.audioGateEnabled;
        doc["gateThresh"]= settings.gateThreshold;
        String out;
        serializeJson(doc, out);
        AsyncWebServerResponse* resp = r->beginResponse(200, "application/json", out);
        resp->addHeader("Access-Control-Allow-Origin", "*");
        resp->addHeader("Cache-Control", "no-store");
        r->send(resp);
    });
    server.on("/api/live", HTTP_POST, [](AsyncWebServerRequest* r) {
        String code = r->hasParam("code", true) ? r->getParam("code", true)->value() : "";
        String name = r->hasParam("name", true) ? r->getParam("name", true)->value() : "";
        String err;
        bool ok = recompile(code, err);
        String curName;
        if (g_stateMu) xSemaphoreTake(g_stateMu, portMAX_DELAY);
        if (ok) {
            g_currentSource = code;
            if (!name.isEmpty() && name.length() <= 32) g_currentName = name;
            g_lastError = "";
        } else {
            g_lastError = err;
        }
        curName = g_currentName;
        int matchIdx = findShowcaseIndexByName(curName);
        if (matchIdx >= 0) g_showcaseIdx = matchIdx;
        g_lastCycleMs = millis();
        if (g_stateMu) xSemaphoreGive(g_stateMu);
        if (ok) markActiveDirty();
        Serial.printf("[net] live name=\"%s\" ok=%d\n", curName.c_str(), ok ? 1 : 0);
        JsonDocument doc;
        doc["ok"]    = ok;
        doc["name"]  = curName;
        doc["error"] = err;
        String out;
        serializeJson(doc, out);
        AsyncWebServerResponse* resp = r->beginResponse(ok ? 200 : 400, "application/json", out);
        resp->addHeader("Access-Control-Allow-Origin", "*");
        resp->addHeader("Cache-Control", "no-store");
        r->send(resp);
    });
    server.on("/api/set", HTTP_ANY, [](AsyncWebServerRequest* r) {
        if (r->hasParam("bright")) {
            int prevB = settings.brightness;
            settings.brightness = constrain(r->getParam("bright")->value().toInt(), 0, 255);
            markSettingsDirty();
            g_broadcastStatus = true;
            Serial.printf("[net] /api/set bright=%d (was %d)\n", settings.brightness, prevB);
        }
        if (r->hasParam("count")) {
            int n = constrain(r->getParam("count")->value().toInt(), 1, MAX_PIXELS);
            bool changed = false;
            int prevN = settings.pixelCount;
            bool locked = (!g_stateMu) || (xSemaphoreTake(g_stateMu, pdMS_TO_TICKS(50)) == pdTRUE);
            prevN = settings.pixelCount;
            if (n != prevN) {
                settings.pixelCount = n;
                if (g_stagedReboot) g_stagedSettings.pixelCount = n;
                if (n < prevN && prevN > g_clearTailTo) g_clearTailTo = prevN;
                changed = true;
            }
            if (locked && g_stateMu) xSemaphoreGive(g_stateMu);
            if (changed) {
                markSettingsDirty();
                g_broadcastStatus = true;
                Serial.printf("[net] /api/set count=%d (was %d, max=%d)\n", n, prevN, MAX_PIXELS);
            }
        }
        if (r->hasParam("powerCap")) {
            String v = r->getParam("powerCap")->value();
            bool prevCap = settings.powerCap;
            settings.powerCap = (v == "1" || v == "true");
            markSettingsDirty();
            g_broadcastStatus = true;
            Serial.printf("[net] /api/set powerCap=%d (was %d)\n", settings.powerCap ? 1 : 0, prevCap ? 1 : 0);
        }
        if (r->hasParam("resetPower")) {
            String v = r->getParam("resetPower")->value();
            if (v == "1" || v == "true") {
                resetBrownoutGuard();
                g_broadcastStatus = true;
            }
        }
        JsonDocument doc;
        doc["ok"]              = true;
        doc["bright"]          = settings.brightness;
        doc["brownoutLockout"] = g_brownoutLockout;
        doc["maxBright"]       = g_brownoutLockout ? 0 : 255;
        doc["maxBrightPct"]    = g_brownoutLockout ? 0 : 100;
        doc["brownouts"]       = g_brownoutCount;
        doc["count"]           = settings.pixelCount;
        doc["powerCap"]        = settings.powerCap;
        String out;
        serializeJson(doc, out);
        AsyncWebServerResponse* resp = r->beginResponse(200, "application/json", out);
        resp->addHeader("Access-Control-Allow-Origin", "*");
        resp->addHeader("Cache-Control", "no-store");
        r->send(resp);
    });
    server.on("/api/reboot", HTTP_POST, [](AsyncWebServerRequest* r) {
        r->send(200, "text/plain", "rebooting");
        scheduleReboot(200);
    });
    server.on("/update", HTTP_GET, [](AsyncWebServerRequest* r) {
        r->send_P(200, "text/html", UPDATE_HTML);
    });
    server.on("/update", HTTP_POST,
        [](AsyncWebServerRequest* r) {
            bool ok = g_otaUploadSeen && g_otaUploadFinished && !Update.hasError();
            g_otaUploadSeen = false;
            g_otaUploadFinished = false;
            AsyncWebServerResponse* resp = r->beginResponse(ok ? 200 : 400, "text/plain", ok ? "OK" : "FAIL");
            resp->addHeader("Connection", "close");
            r->send(resp);
            if (ok) {
                scheduleReboot(350);
            } else {
                if (Update.isRunning()) Update.abort();
                g_otaInProgress = false;
            }
        },
        [](AsyncWebServerRequest* r, String filename, size_t index, uint8_t* data, size_t len, bool final) {
            if (!index) {
                g_otaUploadSeen = true;
                g_otaUploadFinished = false;
                beginOtaDrain();
                r->onDisconnect([]() {
                    if (g_otaInProgress && !g_otaUploadFinished) {
                        if (Update.isRunning()) Update.abort();
                        g_otaUploadSeen = false;
                        g_otaInProgress = false;
                    }
                });
                Serial.printf("OTA Update Start: %s\n", filename.c_str());
                if (!Update.begin(UPDATE_SIZE_UNKNOWN)) {
                    Update.printError(Serial);
                    g_otaUploadSeen = false;
                    g_otaInProgress = false;
                    return;
                }
            }
            g_otaLastActivityMs = millis();
            if (len > 0 && Update.isRunning() && !Update.hasError()) {
                if (Update.write(data, len) != len) {
                    Update.printError(Serial);
                    Update.abort();
                    g_otaUploadSeen = false;
                    g_otaInProgress = false;
                }
            }
            if (final) {
                if (Update.isRunning() && Update.end(true)) {
                    g_otaUploadFinished = true;
                    Serial.printf("OTA Update Success: %uB\n", (unsigned)(index + len));
                } else {
                    if (Update.isRunning()) Update.abort();
                    Update.printError(Serial);
                    g_otaUploadSeen = false;
                    g_otaInProgress = false;
                }
            }
        }
    );
    server.onNotFound([](AsyncWebServerRequest* r) {
        if (settings.captive && g_apMode && !r->url().startsWith("/api/") && r->url() != "/ws") {
            sendPortalRedirect(r);
        } else {
            r->send(404, "text/plain", "not found");
        }
    });
    server.begin();
}

void setup() {
    Serial.begin(115200);
#if ARDUINO_USB_CDC_ON_BOOT
    Serial.setTxTimeoutMs(0);
#endif
    delay(300);
    Serial.printf("Boot reset_reason=%d\n", (int)esp_reset_reason());

    g_progMu   = xSemaphoreCreateMutex();
    g_rmtAdcMu = xSemaphoreCreateMutex();
    g_stateMu  = xSemaphoreCreateMutex();
    g_fsMu     = xSemaphoreCreateMutex();
    g_wsMu     = xSemaphoreCreateMutex();

    if (!LittleFS.begin(true)) Serial.println("LittleFS mount failed");
    if (!LittleFS.exists("/patterns")) LittleFS.mkdir("/patterns");

    const int sunIndex=findShowcaseIndexByName("Bass Sun");
    if (sunIndex>=0) tunes[sunIndex].threshold=1000;
    loadSettings();
    initBrownoutGuard();
    if (settings.cpuMHz!=ESP.getCpuFreqMHz() && !setCpuFrequencyMhz(settings.cpuMHz))
        Serial.println("Clock request rejected, using boot frequency");
    initFastLED();

    // Load active pattern or fallback to default
    bool loadedActive = false;
    String bootSrc, bootName = "Untitled";
    if (g_fsMu) xSemaphoreTake(g_fsMu, portMAX_DELAY);
    if (LittleFS.exists("/active.wfl")) {
        File f = LittleFS.open("/active.wfl", "r");
        if (f) {
            bootSrc = f.readString();
            f.close();
            if (LittleFS.exists("/active_name.txt")) {
                File fn = LittleFS.open("/active_name.txt", "r");
                if (fn) { bootName = fn.readString(); fn.close(); }
            }
        }
    }
    if (g_fsMu) xSemaphoreGive(g_fsMu);
    if (!bootSrc.isEmpty()) {
        String err;
        if (recompile(bootSrc, err)) {
            g_currentSource = bootSrc;
            g_currentName   = bootName;
            g_lastError     = "";
            loadedActive = true;
        }
    }

    if (!loadedActive) {
        const char* defaultSrc = kShowcasePatterns[bootPattern].code;
        String err;
        recompile(defaultSrc, err);
        g_currentSource = defaultSrc;
        g_currentName   = kShowcasePatterns[bootPattern].name;
        g_lastError     = err;
    }
    {
        int bootIdx = findShowcaseIndexByName(g_currentName);
        g_showcaseIdx = (bootIdx >= 0) ? bootIdx : 0;
    }

    Serial.printf("Startup %s pixels=%d GPIO=%d/%d/%d I2S BCLK=%d WS=%d DATA=%d SEL=%d\n",
                  g_currentName.c_str(), settings.pixelCount, settings.pixelPin, settings.mirrorA,
                  settings.mirrorB, settings.micBCLK, settings.micWS, settings.micData, settings.micSel);
    if (g_currentName == "Cymatic Cube")
        Serial.println(settings.micSource ? "Cube: audio reactive" : "Cube: rhythm mode, mic off");
    // Bring up Wi-Fi AP after registering HTTP/WS handlers below so port 80 & DNS are ready immediately.
    if (settings.wifiEnabled) setupWiFi();
    else WiFi.mode(WIFI_OFF);
    if (settings.portalEnabled) startPortal();
    if (settings.wifiEnabled) setupMDNS();



    xTaskCreatePinnedToCore(renderTask, "render", 6144, nullptr, 2, nullptr, 0);

    audio::start();
    startBrownoutRamp();

    g_lastCycleMs = millis();
#ifdef EMBER_AUDIO
    Serial.printf("Ember-Audio ready (reset_reason=%d)\n", (int)esp_reset_reason());
#else
    Serial.printf("Ember ready (reset_reason=%d)\n", (int)esp_reset_reason());
#endif
}

// Broadcast sensor, MAD, & audio gate data to all WS clients at ~6.6Hz (~150ms cadence).
// Uses zero-copy ws.textAll() with compact integer representations to guarantee reliable delivery.
static unsigned long g_lastSensorPush = 0;
static void pushSensors(bool force) {
    if (!wsHasReadyClient()) return;

    unsigned long now = millis();
    if (!force && (int32_t)(now - g_lastSensorPush) < 150) return;
    g_lastSensorPush = now;

    JsonDocument doc;
    buildSensorsJson(doc, false, true);

    String out;
    serializeJson(doc, out);
    wsBroadcastText(out);
}

static void serviceAutoCycle(unsigned long now) {
    if (!settings.autoCycle) return;
    // Advance showcase pattern according to configured cycleSeconds (signed diff immune to AsyncTCP preemption)
    int32_t interval = cycleIntervalMs();
    if ((int32_t)(now - g_lastCycleMs) < interval) return;

    int nextIdx = 0;
    if (g_stateMu) xSemaphoreTake(g_stateMu, portMAX_DELAY);
    g_lastCycleMs = now;
    if (!playlist.empty()) {
        size_t i = 0;
        while (i < playlist.size() && playlist[i] != g_showcaseIdx) ++i;
        g_showcaseIdx = playlist[i == playlist.size() ? 0 : (i+1) % playlist.size()];
    } else g_showcaseIdx = (g_showcaseIdx + 1) % kShowcaseCount;
    if (playlist.empty() && kShowcaseCount > 1 && g_currentName == kShowcasePatterns[g_showcaseIdx].name) {
        g_showcaseIdx = (g_showcaseIdx + 1) % kShowcaseCount;
    }
    nextIdx = g_showcaseIdx;
    if (g_stateMu) xSemaphoreGive(g_stateMu);

    const auto& pat = kShowcasePatterns[nextIdx];
    String err;
    if (recompile(pat.code, err)) {
        g_cycleCount = g_cycleCount + 1;
        if (Serial.availableForWrite() >= 64) {
            Serial.printf("autocycle -> %s (#%d)\n", pat.name, nextIdx);
        }
        if (g_stateMu) xSemaphoreTake(g_stateMu, portMAX_DELAY);
        g_currentName   = pat.name;
        g_currentSource = pat.code;
        g_lastError     = "";
        if (g_stateMu) xSemaphoreGive(g_stateMu);

        JsonDocument resp;
        resp["type"]  = "loaded";
        resp["name"]  = pat.name;
        resp["code"]  = pat.code;
        resp["error"] = "";
        resp["auto"]  = true;
        String out; serializeJson(resp, out);
        wsBroadcastText(out);
    } else {
        if (g_stateMu) xSemaphoreTake(g_stateMu, portMAX_DELAY);
        g_lastError = "autocycle (" + String(pat.name) + "): " + err;
        if (g_stateMu) xSemaphoreGive(g_stateMu);
    }
}

void loop() {
    unsigned long now = millis();
    if (g_pendingReboot && (int32_t)(now - g_rebootAtMs) >= 0) {
        g_otaInProgress = true; // Pause renderTask/audioTask during shutdown
        flushActivePatternIfDirty();
        flushSettingsIfDirty();
        delay(40);
        // Never call HWCDC Serial.flush(): it loops forever with no USB-CDC host attached.
        ESP.restart();
    }
    if (settings.wifiEnabled) ArduinoOTA.handle();
    if (settings.portalEnabled) ws.cleanupClients(4);

    if (g_otaInProgress) {
        // Watchdog: recover from stalled/aborted OTA transfers after 30s of inactivity.
        if (!g_pendingReboot && (int32_t)(millis() - g_otaLastActivityMs) >= 30000) {
            Serial.println("OTA watchdog timeout: restoring normal tasks");
            if (Update.isRunning()) Update.abort();
            g_otaUploadSeen = false;
            g_otaUploadFinished = false;
            g_otaInProgress = false;
        }
    } else {
        serviceBrownoutGuard(now);
        serviceAutoCycle(millis());
        if (g_broadcastStatus) {
            g_broadcastStatus = false;
            sendStatus(nullptr);
        }
        if (g_broadcastPatterns) {
            g_broadcastPatterns = false;
            String plist = String("{\"type\":\"patterns\",\"list\":") + patternListJson() + "}";
            wsBroadcastText(plist);
        }
        bool forcePush = g_forceSensorPush;
        g_forceSensorPush = false;
        if (settings.portalEnabled) pushSensors(forcePush);

        if (g_settingsDirty && (int32_t)(millis() - g_settingsChangedAtMs) >= 250) {
            flushSettingsIfDirty();
        }
        if (g_activeDirty && (int32_t)(millis() - g_activeChangedAtMs) >= 3500) {
            flushActivePatternIfDirty();
        }
    }
    delay(20);
}
