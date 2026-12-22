#pragma once
#include <stdint.h>

constexpr int defaultDurationMs = 3000;
constexpr int minDurationMs = 1000;
constexpr int maxDurationMs = 10000;
constexpr uint32_t maxContinuousMs = 30000;
constexpr uint32_t rearmDelayMs = 1000;

constexpr bool validDurationMs(int value) {
    return value >= minDurationMs && value <= maxDurationMs;
}

constexpr int safeDurationMs(int value) {
    return validDurationMs(value) ? value : defaultDurationMs;
}

// Reject partial numbers, signs and overflow before changing any settings.
constexpr int parseDurationMs(const char *text) {
    int value = 0;
    while (*text) {
        if (*text < '0' || *text > '9') {
            return 0;
        }
        value = value * 10 + (*text++ - '0');
        if (value > maxDurationMs) {
            return 0;
        }
    }
    return validDurationMs(value) ? value : 0;
}

constexpr uint32_t remainingAlertMs(uint32_t startMs, uint32_t durationMs, uint32_t nowMs) {
    uint32_t elapsedMs = nowMs - startMs;
    return elapsedMs < durationMs ? durationMs - elapsedMs : 0;
}

struct AlertTiming {
    uint32_t firstMs = 0;
    uint32_t startMs = 0;
    uint32_t intervalMs = 0;
    bool limited = false;

    constexpr void begin(uint32_t nowMs, int requestedMs) {
        firstMs = nowMs;
        startMs = nowMs;
        intervalMs = safeDurationMs(requestedMs);
        limited = false;
    }

    constexpr bool valid() const {
        return intervalMs >= minDurationMs && intervalMs <= maxDurationMs &&
               startMs - firstMs <= maxContinuousMs - intervalMs;
    }

    constexpr uint32_t remaining(uint32_t nowMs) const {
        return remainingAlertMs(startMs, intervalMs + (limited ? rearmDelayMs : 0), nowMs);
    }

    // Never send an extension shorter than the oldest supported alert.
    constexpr uint32_t extend(uint32_t nowMs, int requestedMs) {
        if (limited || !valid() || !remaining(nowMs)) {
            return 0;
        }
        uint32_t budgetMs = remainingAlertMs(firstMs, maxContinuousMs, nowMs);
        uint32_t nextMs = safeDurationMs(requestedMs);
        limited = nextMs >= budgetMs;
        if (budgetMs < minDurationMs) {
            return 0;
        }
        startMs = nowMs;
        intervalMs = limited ? budgetMs : nextMs;
        return intervalMs;
    }
};

static_assert(parseDurationMs("1000") == 1000 && parseDurationMs("10000") == 10000);
static_assert(!parseDurationMs("999") && !parseDurationMs("10001"));
static_assert(!parseDurationMs("-1") && !parseDurationMs("1500ms") && !parseDurationMs(""));
static_assert(!parseDurationMs("4294968796") && safeDurationMs(-1) == 3000);
static_assert(safeDurationMs(65535) == 3000 && safeDurationMs(1500) == 1500);
static_assert(remainingAlertMs(0xfffffff0u, 1000, 0x10) == 968);
static_assert(remainingAlertMs(0xfffffff0u, 1000, 984) == 0);

constexpr bool verifyAlertLimit(int requestedMs) {
    AlertTiming timing;
    uint32_t originMs = 0xfffff000u;
    timing.begin(originMs, requestedMs);
    for (int i = 0; i < 60 && !timing.limited; i++) {
        uint32_t nowMs = timing.startMs + timing.intervalMs - 400;
        if (!timing.valid() || timing.remaining(nowMs) != 400) {
            return false;
        }
        timing.extend(nowMs, requestedMs);
    }
    uint32_t endMs = timing.startMs + timing.intervalMs;
    return timing.valid() && timing.limited && endMs - originMs <= maxContinuousMs &&
           timing.remaining(endMs) == 1000 && !timing.extend(endMs, requestedMs) &&
           !timing.remaining(endMs + 1000);
}

static_assert(verifyAlertLimit(1000) && verifyAlertLimit(1500) && verifyAlertLimit(3000));
static_assert(verifyAlertLimit(5000) && verifyAlertLimit(8000) && verifyAlertLimit(10000));
static_assert(!AlertTiming{0, 0, 65535, false}.valid());
static_assert(!AlertTiming{0, 0, UINT32_MAX, false}.valid());
