#include <Arduino.h>
#include <Rejuvenation.h>

struct Checkpoint {
    uint32_t cycle;
    uint32_t pattern;
    uint32_t brightness;
};

static constexpr uint32_t limit = 20;
static RTC_NOINIT_ATTR rejuvenation::Record<Checkpoint> memory;
static rejuvenation::Controller<Checkpoint> controller(memory, 0x54455301);
static Checkpoint state{};
static bool healthy;
static rejuvenation::Policy test;

void setup() {
    Serial.begin(115200);
    const bool resumed = controller.begin(state);
    healthy = resumed ? state.cycle > 0 && state.cycle <= limit &&
        state.pattern == state.cycle * 17 && state.brightness == 255 - state.cycle :
        esp_reset_reason() == ESP_RST_POWERON;
    test.ageMs = 2000;
    test.minimumBlock = 0;
    test.quietMs = 2000;
    test.warmupMs = 0;
#if ARDUINO_USB_CDC_ON_BOOT
    test.ageMs = 6500;
#else
    pinMode(5, OUTPUT);
#endif
}

void loop() {
    const uint32_t ms = millis();
#if !ARDUINO_USB_CDC_ON_BOOT
    digitalWrite(5, (ms / 500) % 2);
#endif
    if (c3Boot::due(ms)) {
        c3Boot::report("restart-bench", ms, ms / 10, healthy ? "ok" : "boot-failed");
        Serial.printf("@RESTART %u %u %s\n", state.cycle, limit,
                      !healthy ? "FAIL" : state.cycle == limit ? "DONE" : "RUN");
    }
    if (healthy && state.cycle < limit && controller.ready(false, test)) {
        Serial.flush();
        const uint32_t next = state.cycle + 1;
        controller.restart({next, next * 17, 255 - next});
    }
    delay(10);
}
