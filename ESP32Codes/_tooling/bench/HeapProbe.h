#pragma once
#include <Arduino.h>
#include <esp_heap_caps.h>
#include <esp_timer.h>

// Opt-in bench build only. Call from a slow task at equivalent idle checkpoints.
inline void sampleIdleHeap() {
    multi_heap_info_t info{};
    heap_caps_get_info(&info, MALLOC_CAP_INTERNAL | MALLOC_CAP_8BIT);
    Serial.printf("SOAK %llu %u %u %u\n",
                  static_cast<unsigned long long>(esp_timer_get_time() / 1000),
                  static_cast<unsigned>(info.total_free_bytes),
                  static_cast<unsigned>(info.largest_free_block),
                  static_cast<unsigned>(info.minimum_free_bytes));
}
