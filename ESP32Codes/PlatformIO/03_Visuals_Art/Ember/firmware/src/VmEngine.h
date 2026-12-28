#pragma once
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
    if (!std::isfinite(v)) return 0.0f;
    // Wrap into [0, 1) first so |v| >= 32768 never saturates int32_t on RISC-V.
    v -= floorf(v);
    uint16_t u = (uint16_t)(v * 65536.0f);
    return sin16(u) * (1.0f / 32768.0f);
}

static inline float perlin1D_f(float x) {
    if (!std::isfinite(x)) return 0.0f;
    // inoise8 maps uint16_t -> 0..255.
    uint16_t u = (uint16_t)((int32_t)fmodf(x * 256.0f, 65536.0f) & 0xFFFF);
    return inoise8(u) * (1.0f / 255.0f);
}

static inline float perlin2D_f(float x, float y) {
    if (!std::isfinite(x) || !std::isfinite(y)) return 0.0f;
    uint16_t ux = (uint16_t)((int32_t)fmodf(x * 256.0f, 65536.0f) & 0xFFFF);
    uint16_t uy = (uint16_t)((int32_t)fmodf(y * 256.0f, 65536.0f) & 0xFFFF);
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
            if (!std::isfinite(a[0])) return 0.0f;
            // Cheap 32-bit hash for stable per-pixel randomness (floor matches JS).
            double scaled = floor((double)a[0] * 1000.0);
            int32_t xi = (int32_t)fmod(scaled, 4294967296.0);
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
    const uint8_t* start = p->code.data();
    const uint8_t* ip    = start;
    const uint8_t* end   = start + p->code.size();
    const float*   K     = p->consts.data();
    const size_t   kLen  = p->consts.size();

    out.useRGB = false;
    out.h = 0; out.s = 1; out.v = 1;
    out.r = 0; out.g = 0; out.b = 0;

    g_runT = vars[VAR_T];

    while (ip < end) {
        uint8_t op = *ip++;
        switch (op) {
            case OP_HALT: return true;
            case OP_PUSH_CONST: {
                if (sp >= STACK_DEPTH || ip >= end) return false;
                uint8_t idx = *ip++;
                if (idx >= kLen) return false;
                stack[sp++] = K[idx];
                break;
            }
            case OP_PUSH_VAR: {
                if (sp >= STACK_DEPTH || ip >= end) return false;
                uint8_t idx = *ip++;
                if (idx >= MAX_VARS) return false;
                stack[sp++] = vars[idx];
                break;
            }
            case OP_STORE_VAR: {
                if (sp <= 0 || ip >= end) return false;
                uint8_t idx = *ip++;
                if (idx >= MAX_VARS) return false;
                vars[idx] = stack[--sp];
                break;
            }
            case OP_ADD: if (sp < 2) return false; stack[sp-2] += stack[sp-1]; sp--; break;
            case OP_SUB: if (sp < 2) return false; stack[sp-2] -= stack[sp-1]; sp--; break;
            case OP_MUL: if (sp < 2) return false; stack[sp-2] *= stack[sp-1]; sp--; break;
            case OP_DIV:
                if (sp < 2) return false;
                stack[sp-2] = (stack[sp-1] != 0.0f) ? stack[sp-2] / stack[sp-1] : 0.0f;
                sp--; break;
            case OP_MOD: {
                if (sp < 2) return false;
                float r = stack[sp-1];
                float l = stack[sp-2];
                stack[sp-2] = (r != 0.0f) ? (l - floorf(l / r) * r) : 0.0f;
                sp--; break;
            }
            case OP_NEG: if (sp < 1) return false; stack[sp-1] = -stack[sp-1]; break;
            case OP_LT: if (sp < 2) return false; stack[sp-2] = stack[sp-2] <  stack[sp-1] ? 1.0f : 0.0f; sp--; break;
            case OP_GT: if (sp < 2) return false; stack[sp-2] = stack[sp-2] >  stack[sp-1] ? 1.0f : 0.0f; sp--; break;
            case OP_LE: if (sp < 2) return false; stack[sp-2] = stack[sp-2] <= stack[sp-1] ? 1.0f : 0.0f; sp--; break;
            case OP_GE: if (sp < 2) return false; stack[sp-2] = stack[sp-2] >= stack[sp-1] ? 1.0f : 0.0f; sp--; break;
            case OP_EQ: if (sp < 2) return false; stack[sp-2] = fabsf(stack[sp-2] - stack[sp-1]) < 1e-5f ? 1.0f : 0.0f; sp--; break;
            case OP_NE: if (sp < 2) return false; stack[sp-2] = fabsf(stack[sp-2] - stack[sp-1]) >= 1e-5f ? 1.0f : 0.0f; sp--; break;
            case OP_JMP: {
                if ((end - ip) < 2) return false;
                int16_t rel = (int16_t)(ip[0] | (ip[1] << 8));
                ptrdiff_t offset = (ip - start) + 2 + rel;
                ptrdiff_t total = end - start;
                if (offset < 0 || offset >= total) return false;
                ip = start + offset;
                break;
            }
            case OP_JMP_FALSE: {
                if ((end - ip) < 2 || sp < 1) return false;
                int16_t rel = (int16_t)(ip[0] | (ip[1] << 8));
                ip += 2;
                if (stack[--sp] == 0.0f) {
                    ptrdiff_t offset = (ip - start) + rel;
                    ptrdiff_t total = end - start;
                    if (offset < 0 || offset >= total) return false;
                    ip = start + offset;
                }
                break;
            }
            case OP_CALL: {
                if ((end - ip) < 2) return false;
                uint8_t fn   = *ip++;
                uint8_t argc = *ip++;
                if (argc > 4 || sp < argc) return false;
                float args[4] = {0,0,0,0};
                for (int i = argc - 1; i >= 0; i--) args[i] = stack[--sp];
                if (sp >= STACK_DEPTH) return false;
                stack[sp++] = callFn(fn, args, argc);
                break;
            }
            case OP_HSV: {
                if (sp < 3) return false;
                out.useRGB = false;
                float vv = stack[--sp];
                float ss = stack[--sp];
                float hh = stack[--sp];
                out.h = hh; out.s = ss; out.v = vv;
                break;
            }
            case OP_RGB: {
                if (sp < 3) return false;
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

