// Compile production bytecode and run it against deterministic hardware inputs.
#include <cassert>
#include <cmath>
#include <cstdint>
#include <cstring>
#include <string>
#include <vector>
#include <algorithm>
#include <cstddef>

#include <atomic>

struct String : std::string {
    using std::string::string;
    String() = default;
    String(const std::string& text) : std::string(text) {}
    int indexOf(const char* text) const {
        const auto pos = find(text);
        return pos == npos ? -1 : static_cast<int>(pos);
    }
    void trim() {
        erase(0, find_first_not_of(" \r\n\t"));
        erase(find_last_not_of(" \r\n\t") + 1);
    }
};

String operator+(String text, uint8_t value) {
    return text + std::to_string(value);
}

struct {
    bool audioGateEnabled = true;
} settings;
float g_gateEnvelope = 0.25f;
int16_t sin16(uint16_t) { return 0; }
uint8_t inoise8(uint16_t, uint16_t = 0) { return 0; }
long random(long low, long) { return low; }

namespace audio {
    float vu() { return 0.5f; }
    float peak() { return 0.75f; }
    float pitch() { return 0.125f; }
    float beat() { return 1.0f; }
    float mad() { return 15000; }
    float band(int n) { return n / 8.0f; }
}

#include "../../../PlatformIO/03_Visuals_Art/Ember/firmware/src/VmEngine.h"

#include "../../../PlatformIO/03_Visuals_Art/Ember/firmware/src/Showcase.h"
constexpr int kShowcaseCount = sizeof(kShowcasePatterns) / sizeof(kShowcasePatterns[0]);
constexpr int portMAX_DELAY = 10000;
constexpr bool pdTRUE = true;
constexpr int g_progMu = 1;
bool available = true;
bool locked = false;
bool xSemaphoreTake(int, int) {
    assert(!locked);
    locked = available;
    return locked;
}
void xSemaphoreGive(int) {
    assert(locked);
    locked = false;
}
#include "../../../PlatformIO/03_Visuals_Art/Ember/firmware/src/vm/LiveProgram.h"

static void testShowcase() {
    String error;
    for (const auto& entry : kShowcasePatterns) {
        assert(recompile(entry.code, error));
        assert(!locked && error.empty());
        const auto* program = g_program.load();
        if (String(entry.name) == "Cymatic Cube") {
            assert(program->cymatic);
            continue;
        }
        float vars[vm::MAX_VARS] = {};
        vars[vm::VAR_N] = vars[vm::VAR_PIXELCOUNT] = 64;
        vars[vm::VAR_I] = vars[vm::VAR_INDEX] = 7;
        vars[vm::VAR_T] = vars[vm::VAR_TIME] = 1.5f;
        vm::RunResult out;
        assert(vm::exec(program, vars, out));
        if (String(entry.name) == "Bass Sun") {
            assert(program->sun);
        }
    }
    auto* last = g_program.load();
    assert(!recompile("unknown(1)", error));
    assert(g_program.load() == last && !error.empty());
    available = false;
    assert(!recompile("rgb(1,0,0)", error));
    assert(g_program.load() == last && !locked);
    delete g_program.exchange(nullptr);
}

vm::RunResult evaluate(const String& source, float seconds = 0) {
    vm::Compiler compiler(source);
    assert(compiler.compile());
    float vars[vm::MAX_VARS] = {};
    vars[vm::VAR_T] = seconds;
    vars[vm::VAR_I] = 2;
    vars[vm::VAR_N] = 8;
    vm::RunResult result;
    assert(vm::exec(&compiler.prog, vars, result));
    return result;
}

int main() {
    testShowcase();
    auto a = evaluate("x=i/n; if (x<0.5) {hsv(x,1,time(4));} else {rgb(1,0,0);}", 3);
    assert(!a.useRGB && a.h == 0.25f && a.s == 1 && a.v == 0.75f);
    auto b = evaluate("rgb(lerp(0,1,0.25),square(0.25),2>3?0:1);");
    assert(b.useRGB && b.r == 0.25f && b.g == 1 && b.b == 1);
    auto c = evaluate("/* inputs */ rgb(mad(), gate(), bass());");
    assert(c.r == 0.5f && c.g == 0.25f && c.b == 0.0625f);
    auto d = evaluate("rgb(time(2),time(0),fade());", 4.5f);
    assert(d.r == 0.25f && d.g == 0 && d.b == 0.25f);
    for (String bad : {"unknown(1)", "rgb(1)", "hsv(1,2,3,4)", "}", "x=(1;"}) {
        vm::Compiler compiler(bad);
        assert(!compiler.compile());
        assert(compiler.failed && !compiler.err.empty());
    }
    vm::Compiler deep(String(40, '(') + "1" + String(40, ')'));
    assert(!deep.compile());
    vm::Program malformed;
    malformed.code = {vm::OP_PUSH_CONST, 0, vm::OP_HALT};
    float vars[vm::MAX_VARS] = {};
    vm::RunResult result;
    assert(!vm::exec(&malformed, vars, result));
    malformed.code = {vm::OP_JMP, 0xfd, 0xff};
    assert(!vm::exec(&malformed, vars, result));
    malformed.code = {vm::OP_CALL, vm::FN__COUNT, 0, vm::OP_HALT};
    assert(!vm::exec(&malformed, vars, result));
}
