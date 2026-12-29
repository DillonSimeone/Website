#pragma once
#include <Arduino.h>

// Tokenizer
enum TokenType { T_NUM, T_VAR, T_OP, T_LPAREN, T_RPAREN, T_COMMA, T_ASSIGN, T_SEMI, T_FUNC, T_END, T_ERR };
struct Token { TokenType type; String text; float num; };

class Lexer {
public:
    const String& src;
    int pos = 0;

    Lexer(const String& s) : src(s), pos(0) {}

    char peek() { return pos < src.length() ? src[pos] : '\0'; }
    char get() { return pos < src.length() ? src[pos++] : '\0'; }
    void skipWhitespace() { while (isspace(peek())) get(); }

    Token next() {
        skipWhitespace();
        if (pos >= src.length()) return {T_END, "", 0};

        char c = peek();

        // Numbers
        if (isdigit(c) || (c == '.' && isdigit(src[pos+1]))) {
            String num = "";
            while (isdigit(peek()) || peek() == '.') num += get();
            return {T_NUM, num, num.toFloat()};
        }

        // Identifiers and keywords
        if (isalpha(c) || c == '_') {
            String id = "";
            while (isalnum(peek()) || peek() == '_') id += get();
            // Check if it's a function (followed by '(')
            skipWhitespace();
            if (peek() == '(') return {T_FUNC, id, 0};
            return {T_VAR, id, 0};
        }

        // Operators
        if (c == '+' || c == '-' || c == '*' || c == '/' || c == '%') {
            get();
            return {T_OP, String(c), 0};
        }

        // Comparison operators
        if (c == '<' || c == '>') {
            get();
            if (peek() == '=') { get(); return {T_OP, String(c) + "=", 0}; }
            return {T_OP, String(c), 0};
        }
        if (c == '=' && pos + 1 < src.length() && src[pos+1] == '=') {
            get(); get();
            return {T_OP, "==", 0};
        }

        // Ternary operator
        if (c == '?') { get(); return {T_OP, "?", 0}; }
        if (c == ':') { get(); return {T_OP, ":", 0}; }

        // Single chars
        if (c == '(') { get(); return {T_LPAREN, "(", 0}; }
        if (c == ')') { get(); return {T_RPAREN, ")", 0}; }
        if (c == ',') { get(); return {T_COMMA, ",", 0}; }
        if (c == '=') { get(); return {T_ASSIGN, "=", 0}; }
        if (c == ';' || c == '\n') { get(); return {T_SEMI, ";", 0}; }
        if (c == '{' || c == '}') { get(); return {T_SEMI, ";", 0}; } // Treat braces as statement separators

        get(); // Skip unknown
        return next();
    }
};
