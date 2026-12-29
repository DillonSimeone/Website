#pragma once
#include "Builtins.h"

namespace vm {

struct RunResult {
    bool   useRGB;
    float  h, s, v;   // when !useRGB
    float  r, g, b;   // when useRGB
};

inline bool exec(const Program* p, float* vars, RunResult& out) {
    if (!p || !vars || p->code.empty()) return false;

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

    const float timeSeconds = vars[VAR_T];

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
                if (rel < 0 || offset >= total) return false;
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
                    if (rel < 0 || offset >= total) return false;
                    ip = start + offset;
                }
                break;
            }
            case OP_CALL: {
                if ((end - ip) < 2) return false;
                uint8_t fn   = *ip++;
                uint8_t argc = *ip++;
                if (fn >= FN__COUNT || argc > 4 || sp < argc) return false;
                float args[4] = {0,0,0,0};
                for (int i = argc - 1; i >= 0; i--) args[i] = stack[--sp];
                if (sp >= STACK_DEPTH) return false;
                stack[sp++] = callFn(fn, args, timeSeconds);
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
