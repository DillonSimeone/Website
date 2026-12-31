#pragma once

namespace trial {
static void poll() {
    static uint32_t last = 0;
    static uint32_t start = 0;
    const uint32_t now = millis();
    if (now - last >= 1000) {
        last = now;
        Serial.printf("\n@CHECK %u %d %d %d %u %d %llu %s\n", now, esp_reset_reason(),
                      c3Boot::hygiene(), startupHealth::finished, renderedFrames.load(),
                      settings.brightness, ageMs, g_currentName.c_str());
    }
    if (!startupHealth::finished) {
        return;
    }
    if (!start && !freezeRenderer.load() && Serial.available()) {
        const int command = Serial.read();
        if (command == 'D') {
            const int index = findShowcaseIndexByName(g_currentName == "Bass Sun" ? "Cymatic Cube" : "Bass Sun");
            if (index < 0) {
                return;
            }
            String err;
            if (!recompile(kShowcasePatterns[index].code, err)) {
                return;
            }
            xSemaphoreTake(g_stateMu, portMAX_DELAY);
            g_currentSource = kShowcasePatterns[index].code;
            g_currentName = kShowcasePatterns[index].name;
            settings.brightness = 37;
            xSemaphoreGive(g_stateMu);
            start = now;
        } else if (command == 'L' || command == 'R') {
            Serial.printf("\n@STALL %c %u %u\n", command, now, renderedFrames.load());
            if (command == 'L') {
                for (;;) {
                    delay(100);
                }
            }
            freezeRenderer.store(true);
        }
    }
    if (start) {
        const uint32_t elapsed = now - start;
        // Step the monotonic age used by Controller only. Keep the watchdog on real time.
        if (elapsed < 2000) {
            ageMs = 86399000;
        } else if (elapsed < 4000) {
            ageMs = 86400000;
        } else if (elapsed < 6000) {
            if (ageMs != 86500000) {
                ageMs = 86500000;
                rejuvenation::Observer().canHandle(static_cast<AsyncWebServerRequest*>(nullptr));
            }
        } else if (elapsed < 9000) {
            ageMs = 86679000;
        } else {
            ageMs = 86680000;
        }
    }
}
}
