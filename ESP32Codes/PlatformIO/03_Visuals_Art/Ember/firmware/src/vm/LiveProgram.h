#pragma once

// Compile before locking. The renderer borrows the active program under g_progMu.
std::atomic<vm::Program*> g_program{nullptr};

static bool installProgram(vm::Program* next, String& error) {
    if (!g_progMu || xSemaphoreTake(g_progMu, portMAX_DELAY) != pdTRUE) {
        delete next;
        error = "program busy";
        return false;
    }
    vm::Program* old = g_program.exchange(next, std::memory_order_relaxed);
    xSemaphoreGive(g_progMu);
    delete old;
    error = "";
    return true;
}

static bool recompile(const String& source, String& error) {
    String command = source;
    command.trim();
    if (command == "cymaticCube();") {
        auto* program = new vm::Program();
        program->cymatic = true;
        return installProgram(program, error);
    }

    vm::Compiler compiler(source);
    if (!compiler.compile()) {
        error = compiler.err;
        return false;
    }
    for (int i = 0; i < kShowcaseCount; ++i) {
        if (command == kShowcasePatterns[i].code) {
            auto& program = compiler.prog;
            program.preset = i;
            program.reactive = command.indexOf("band(") >= 0 || command.indexOf("vu(") >= 0 ||
                command.indexOf("beat(") >= 0 || command.indexOf("pitch(") >= 0 ||
                command.indexOf("bass(") >= 0 || command.indexOf("mid(") >= 0 ||
                command.indexOf("treble(") >= 0;
            program.sun = !strcmp(kShowcasePatterns[i].name, "Bass Sun");
            break;
        }
    }
    return installProgram(new vm::Program(std::move(compiler.prog)), error);
}
