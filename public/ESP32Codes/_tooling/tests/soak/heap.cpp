#include "app/Cadence.h"
#include "web/PatternUpload.h"
#include "web/StateFields.h"
#include <algorithm>
#include <cassert>
#include <cstdio>
#include <cstring>
#include <string>

// A fixed first-fit arena. Count rounded bytes and contiguous runs independently.
class Arena : public ArduinoJson::Allocator {
    static constexpr size_t unit = 16;
    static constexpr size_t count = 2048;
    alignas(16) unsigned char bytes[count * unit]{};
    uint16_t spans[count]{};

    size_t index(void* ptr) const {
        size_t i = (static_cast<unsigned char*>(ptr) - bytes) / unit;
        assert(i < count && spans[i] && spans[i] != UINT16_MAX);
        return i;
    }

public:
    size_t live = 0;
    size_t peak = 0;
    size_t allocations = 0;
    size_t largest() const {
        size_t best = 0;
        size_t run = 0;
        for (auto span : spans) {
            run = span ? 0 : run + unit;
            best = std::max(best, run);
        }
        return best;
    }

    void* allocate(size_t size) override {
        if (!size || size > sizeof(bytes)) {
            return nullptr;
        }
        const auto n = (size + unit - 1) / unit;
        size_t run = 0;
        for (size_t i = 0; i < count; ++i) {
            run = spans[i] ? 0 : run + 1;
            if (run == n) {
                const auto start = i + 1 - n;
                std::fill_n(spans + start, n, UINT16_MAX);
                spans[start] = n;
                live += n * unit;
                peak = std::max(peak, live);
                ++allocations;
                return bytes + start * unit;
            }
        }
        return nullptr;
    }

    void deallocate(void* ptr) override {
        if (ptr) {
            const auto i = index(ptr);
            const auto n = spans[i];
            live -= n * unit;
            std::fill_n(spans + i, n, 0);
        }
    }

    void* reallocate(void* ptr, size_t size) override {
        if (!size) {
            deallocate(ptr);
            return nullptr;
        }
        if (!ptr) {
            return allocate(size);
        }
        auto result = allocate(size);
        if (result) {
            memcpy(result, ptr, std::min(size, spans[index(ptr)] * unit));
            deallocate(ptr);
        }
        return result;
    }
};

int main() {
    using namespace haxel::web;
    Arena probe;
    const size_t capacity = probe.largest();
    void* blocks[8];
    for (auto& block : blocks) {
        block = probe.allocate(4096);
        assert(block);
    }
    for (int i = 0; i < 8; i += 2) {
        probe.deallocate(blocks[i]);
    }
    assert(probe.live == capacity / 2 && probe.largest() == 4096);
    assert(!probe.allocate(8192));
    for (int i = 1; i < 7; i += 2) {
        probe.deallocate(blocks[i]);
    }
    assert(probe.live && probe.largest() < capacity);
    probe.deallocate(blocks[7]);
    assert(!probe.live && probe.largest() == capacity);

    haxel::app::Cadence cadence;
    PatternUpload<std::string> upload;
    Arena heap;
    for (int day = 1; day <= 400; ++day) {
        // Exercise every scheduled house tick, even across millis rollover.
        for (unsigned tick = 1; tick <= 86400000 / cadence.houseMs; ++tick) {
            const auto due = cadence.advance();
            assert(due.radioPower == (tick % 1500 == 0));
            assert(due.controls == (tick % 5 == 0));
            assert(due.displayAndBroadcast == (tick % 10 == 0));
        }
        assert(upload.accept("old", "", "partial", 0, 2) == UploadResult::Pending);
        assert(upload.accept("new", "", "fresh", 0, 1) == UploadResult::Complete);
        assert(!strcmp(upload.code(), "fresh"));
        for (int request = 0; request < 25; ++request) {
            {
                JsonDocument doc(&heap);
                const auto format = request % 2 ? PinFormat::Ble : PinFormat::Http;
                writePinInfo(doc.to<JsonObject>(), format, 21, [=](int pin) {
                    return pin < request ? "busy" : nullptr;
                });
                assert(!doc.overflowed());
                std::string wire;
                serializeJson(doc, wire);
                JsonDocument parsed(&heap);
                assert(!deserializeJson(parsed, wire) && parsed["maxPin"] == 21);
                wire.pop_back();
                assert(deserializeJson(parsed, wire));
            }
            assert(!heap.live && heap.largest() == capacity);
        }
    }
    printf("Heap soak: 400 days, 10000 cycles, %zu allocations, %zu peak bytes, %zu largest restored, %zu retained\n",
           heap.allocations, heap.peak, heap.largest(), heap.live);
}
