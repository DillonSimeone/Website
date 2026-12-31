#pragma once
#include <esp_task_wdt.h>

// Single-core C3 only. The time limit is read from the independent system timer.
static void lockTrial() {
    if (!startupHealth::finished || !Serial.available()) {
        return;
    }
    const String command = Serial.readStringUntil('\n');
    if (command == "LOCK-TASKS") {
        Serial.printf("\n@LOCK TASKS %u idle=%d\n", millis(),
                      esp_task_wdt_status(xTaskGetIdleTaskHandle()));
        delay(150);
        const int64_t until = esp_timer_get_time() + 12000000;
        vTaskSuspendAll();
        while (esp_timer_get_time() < until) {
            asm volatile("nop");
        }
        xTaskResumeAll();
        Serial.println("\n@LIMIT TASKS");
    } else if (command == "LOCK-TICK") {
        Serial.printf("\n@LOCK TICK %u\n", millis());
        delay(150);
        const int64_t until = esp_timer_get_time() + 3000000;
        portDISABLE_INTERRUPTS();
        while (esp_timer_get_time() < until) {
            asm volatile("nop");
        }
        portENABLE_INTERRUPTS();
        Serial.println("\n@LIMIT TICK");
    }
}
