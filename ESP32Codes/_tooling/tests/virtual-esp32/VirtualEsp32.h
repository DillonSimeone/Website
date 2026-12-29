#pragma once
#include <algorithm>
#include <array>
#include <cassert>
#include <cstdint>
#include <map>
#include <string>
#include <variant>
#include <vector>

enum ResetReason { ESP_RST_POWERON, ESP_RST_SW, ESP_RST_EXT, ESP_RST_BROWNOUT, ESP_RST_TASK_WDT };

namespace virtualEsp {
using Value = std::variant<uint8_t, uint16_t, uint32_t, int, float, bool, std::string>;
using Namespace = std::map<std::string, Value>;
struct PowerCut {
    std::string stage;
};

struct Board {
    unsigned cutAfter = 0;
    void checkpoint(const std::string& stage) {
        if (cutAfter && --cutAfter == 0) {
            throw PowerCut{stage};
        }
    }
    std::map<std::string, Namespace> nvs;
    std::vector<std::string> events;
    std::array<int, 32> levels{};
    uint32_t nowMs = 0;
    unsigned generation = 0;
    ResetReason reason = ESP_RST_POWERON;
    bool failNvsOpen = false;
    bool failNvsWrite = false;
    bool failMount = false;
    bool failTask = false;
    int failMutex = 0;
    int mutexCount = 0;
    int lock = 0;
    int cpuMHz = 160;

    void record(const std::string& action) {
        events.push_back(action);
    }
    void reset(ResetReason resetReason) {
        auto saved = std::move(nvs);
        const auto next = generation + 1;
        *this = Board{};
        generation = next;
        nvs = std::move(saved);
        reason = resetReason;
        record("reset");
    }
};
inline Board board;
} // namespace virtualEsp

inline auto& nowMs = virtualEsp::board.nowMs;
inline uint32_t millis() { return nowMs; }
inline void delay(uint32_t ms) { nowMs += ms; }
inline ResetReason esp_reset_reason() { return virtualEsp::board.reason; }
constexpr int OUTPUT = 1, pdPASS = 1, portMAX_DELAY = -1;
inline void pinMode(int pin, int) { virtualEsp::board.levels.at(pin) = 0; }
inline void analogWrite(int pin, int value) { virtualEsp::board.levels.at(pin) = value; }
inline int digitalRead(int pin) { return virtualEsp::board.levels.at(pin); }
inline int xSemaphoreCreateMutex() {
    auto& board = virtualEsp::board;
    ++board.mutexCount;
    return board.failMutex == board.mutexCount ? 0 : board.mutexCount;
}
inline void xSemaphoreTake(int id, int) {
    assert(id && !virtualEsp::board.lock);
    virtualEsp::board.lock = id;
}
inline void xSemaphoreGive(int id) {
    assert(id && virtualEsp::board.lock == id);
    virtualEsp::board.lock = 0;
}
inline int xTaskCreatePinnedToCore(void (*)(void*), const char* name, int, void*, int, void*, int) {
    virtualEsp::board.record(std::string("task:") + name);
    return virtualEsp::board.failTask ? 0 : pdPASS;
}
inline bool setCpuFrequencyMhz(int value) {
    virtualEsp::board.cpuMHz = value;
    return true;
}
struct VirtualChip {
    uint64_t getEfuseMac() const { return 0; }
    int getCpuFreqMHz() const { return virtualEsp::board.cpuMHz; }
};
inline VirtualChip ESP;
struct VirtualSerial {
    void begin(int) { virtualEsp::board.record("serial"); }
    void setTxTimeoutMs(int) {}
    void println(const char*) {}
    template<class... Args> void printf(const char*, Args...) {}
};
inline VirtualSerial Serial;
