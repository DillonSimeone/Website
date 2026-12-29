#pragma once
#include "Bytecode.h"
#include "Lexer.h"

namespace vm {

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
                // Implicit declaration as 0. read-before-write returns 0.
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

} // namespace vm
