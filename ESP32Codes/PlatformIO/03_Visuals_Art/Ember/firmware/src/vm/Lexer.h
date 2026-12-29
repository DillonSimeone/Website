#pragma once

namespace vm {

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

} // namespace vm
