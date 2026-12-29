#pragma once
#include <algorithm>
#include <cmath>
#include <string>

using std::min;
using std::max;
constexpr double PI = 3.141592653589793;
constexpr double TWO_PI = 2 * PI;

inline float constrain(float x, float low, float high) {
    return min(high, max(low, x));
}

// Host subset of Arduino String used by Lexer and PatternVM.
struct String : std::string {
    using std::string::string;
    String() = default;
    String(char c) : std::string(1, c) {}
    String(const std::string& s) : std::string(s) {}
    int length() const {
        return static_cast<int>(size());
    }
    float toFloat() const {
        return std::strtof(c_str(), nullptr);
    }
};
