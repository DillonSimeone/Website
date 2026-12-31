#pragma once
#include "Lexer.h"
#include <FastLED.h>
#include <map>
#include <cmath>

// Simple recursive descent parser + evaluator
class PatternVM {
    std::map<String, float> vars;

public:
    Lexer* lex;
    Token cur;
    String error;
    float h = 0, s = 1, v = 1;
    float r = 0, g = 0, b = 0;
    bool useRGB = false;

    void advance() { cur = lex->next(); }

    // Ternary: condition ? true_val : false_val
    float parseTernary() {
        float cond = parseComparison();
        if (cur.type == T_OP && cur.text == "?") {
            advance();
            float trueVal = parseComparison();
            if (cur.type == T_OP && cur.text == ":") {
                advance();
                float falseVal = parseComparison();
                return (cond != 0) ? trueVal : falseVal;
            }
            return trueVal;
        }
        return cond;
    }

    // Comparison: < > <= >= ==
    float parseComparison() {
        float left = parseExpr();
        while (cur.type == T_OP && (cur.text == "<" || cur.text == ">" || cur.text == "<=" || cur.text == ">=" || cur.text == "==")) {
            String op = cur.text;
            advance();
            float right = parseExpr();
            if (op == "<") left = left < right ? 1 : 0;
            else if (op == ">") left = left > right ? 1 : 0;
            else if (op == "<=") left = left <= right ? 1 : 0;
            else if (op == ">=") left = left >= right ? 1 : 0;
            else if (op == "==") left = (fabs(left - right) < 0.0001f) ? 1 : 0;
        }
        return left;
    }

    float parseExpr() {
        float left = parseTerm();
        while (cur.type == T_OP && (cur.text == "+" || cur.text == "-")) {
            String op = cur.text;
            advance();
            float right = parseTerm();
            left = (op == "+") ? left + right : left - right;
        }
        return left;
    }

    float parseTerm() {
        float left = parseFactor();
        while (cur.type == T_OP && (cur.text == "*" || cur.text == "/" || cur.text == "%")) {
            String op = cur.text;
            advance();
            float right = parseFactor();
            if (op == "*") left *= right;
            else if (op == "/") left = (right != 0) ? left / right : 0;
            else left = fmod(left, right);
        }
        return left;
    }

    float parseFactor() {
        // Unary minus
        if (cur.type == T_OP && cur.text == "-") {
            advance();
            return -parseFactor();
        }

        // Number
        if (cur.type == T_NUM) {
            float v = cur.num;
            advance();
            return v;
        }

        // Variable
        if (cur.type == T_VAR) {
            String name = cur.text;
            advance();
            if (vars.count(name)) return vars[name];
            return 0;
        }

        // Function call
        if (cur.type == T_FUNC) {
            String fname = cur.text;
            advance(); // skip func name
            if (cur.type == T_LPAREN) advance(); // skip '('

            // No built-in consumes more than three arguments.
            float args[3] = {};
            int count = 0;
            while (cur.type != T_RPAREN && cur.type != T_END) {
                const int before = lex->pos;
                const float value = parseExpr();
                if (count < 3) {
                    args[count++] = value;
                }
                if (before == lex->pos && cur.type != T_COMMA) {
                    cur.type = T_END;
                    return 0;
                }
                if (cur.type == T_COMMA) advance();
            }
            if (cur.type == T_RPAREN) advance(); // skip ')'

            // Built-in functions
            if (fname == "sin" && count >= 1) return sin(args[0] * TWO_PI);
            if (fname == "cos" && count >= 1) return cos(args[0] * TWO_PI);
            if (fname == "abs" && count >= 1) return fabs(args[0]);
            if (fname == "min" && count >= 2) return min(args[0], args[1]);
            if (fname == "max" && count >= 2) return max(args[0], args[1]);
            if (fname == "sqrt" && count >= 1) return sqrt(fabs(args[0]));
            if (fname == "pow" && count >= 2) return pow(args[0], args[1]);
            if (fname == "floor" && count >= 1) return floor(args[0]);
            if (fname == "ceil" && count >= 1) return ceil(args[0]);
            if (fname == "frac" && count >= 1) return args[0] - floor(args[0]);
            if (fname == "clamp" && count >= 3) return constrain(args[0], args[1], args[2]);
            if (fname == "wave" && count >= 1) return (sin(args[0] * TWO_PI) + 1) / 2;
            if (fname == "triangle" && count >= 1) { float t = fmod(args[0], 1.0f); if (t < 0) t += 1; return t < 0.5f ? t * 2 : 2 - t * 2; }

            // Color output functions
            if (fname == "hsv" && count >= 3) {
                h = fmod(args[0], 1.0f); if (h < 0) h += 1;
                s = constrain(args[1], 0.0f, 1.0f);
                v = constrain(args[2], 0.0f, 1.0f);
                useRGB = false;
                return 0;
            }
            if (fname == "rgb" && count >= 3) {
                r = constrain(args[0], 0.0f, 1.0f);
                g = constrain(args[1], 0.0f, 1.0f);
                b = constrain(args[2], 0.0f, 1.0f);
                useRGB = true;
                return 0;
            }

            return 0;
        }

        // Parentheses
        if (cur.type == T_LPAREN) {
            advance();
            float v = parseExpr();
            if (cur.type == T_RPAREN) advance();
            return v;
        }

        return 0;
    }

    void parseStatement() {
        if (cur.type == T_END || cur.type == T_SEMI) return;

        // Check for assignment: var = expr
        if (cur.type == T_VAR) {
            String name = cur.text;
            Token next = lex->next();
            if (next.type == T_ASSIGN) {
                cur = lex->next();
                float val = parseTernary();
                vars[name] = val;
                return;
            }
            // Not assignment, rewind (hacky but works)
            lex->pos -= next.text.length();
            cur.type = T_VAR;
        }

        // Expression statement (function calls like hsv(), rgb(), etc.)
        parseTernary();
    }


    void resetVariables() {
        vars.clear();
    }

    void run(const String& code, int index, int pixelCount, float time) {
        // Reset state
        h = 0;
        s = 1;
        v = 1;
        r = 0;
        g = 0;
        b = 0;
        useRGB = false;
        error = "";

        // Set up built-in variables
        vars["index"] = index;
        vars["i"] = index;
        vars["pixelCount"] = pixelCount;
        vars["n"] = pixelCount;
        vars["time"] = time;
        vars["t"] = time;
        vars["PI"] = PI;

        // Parse and execute
        Lexer lexer(code);
        lex = &lexer;
        advance();

        while (cur.type != T_END) {
            const int before = lex->pos;
            parseStatement();
            if (cur.type == T_SEMI) {
                advance();
            } else if (before == lex->pos) {
                break;
            }
        }
    }

    CRGB getColor() {
        if (useRGB) {
            return CRGB(r * 255, g * 255, b * 255);
        }
        return CHSV(h * 255, s * 255, v * 255);
    }
};
