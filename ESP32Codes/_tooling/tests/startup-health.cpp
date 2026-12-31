#include <cassert>
#include <initializer_list>
#include <cstdio>
#include <StartupHealth.h>

#define STARTUP_HEALTH_HOST
#define CONFIG_BOOTLOADER_APP_ROLLBACK_ENABLE 1
#define ESP_IDF_VERSION_MAJOR 5
#define RTC_NOINIT_ATTR
using esp_err_t = int;
using esp_timer_handle_t = int;
using esp_ota_img_states_t = int;
enum { ESP_OK, ESP_FAIL, ESP_ERR_NOT_FOUND, ESP_OTA_IMG_PENDING_VERIFY,
       ESP_RST_PANIC, ESP_RST_WDT, ESP_RST_TASK_WDT, ESP_RST_INT_WDT, ESP_RST_SW };
struct esp_timer_create_args_t {
    void (*callback)(void*);
    const char* name;
};
struct Image {
    uint8_t app_elf_sha256[32];
};
static Image image{};
static uint32_t clockMs;
static int resetReason, status, accepts, rolls, repairs, timer;
static bool pendingImage, previousImage, acceptFails, rollbackFails, timerFails;
enum class Exit { restart, rollback, repair };
uint32_t millis() { return clockMs; }
const Image* esp_app_get_description() { return &image; }
const Image* esp_ota_get_running_partition() { return &image; }
int esp_reset_reason() { return resetReason; }
int esp_ota_get_state_partition(const Image*, int* state) {
    *state = pendingImage ? ESP_OTA_IMG_PENDING_VERIFY : 0;
    return status;
}
bool esp_ota_check_rollback_is_possible() { return previousImage; }
int esp_ota_mark_app_valid_cancel_rollback() {
    ++accepts;
    return acceptFails ? ESP_FAIL : ESP_OK;
}
int esp_ota_mark_app_invalid_rollback_and_reboot() {
    ++rolls;
    if (rollbackFails) {
        return ESP_FAIL;
    }
    throw Exit::rollback;
}
void esp_restart() { throw Exit::restart; }
int esp_timer_create(const esp_timer_create_args_t*, int*) { return timerFails ? ESP_FAIL : ESP_OK; }
int esp_timer_start_once(int, uint64_t us) {
    assert(us == 60000000);
    ++timer;
    return ESP_OK;
}
void esp_timer_stop(int) { --timer; }
void esp_timer_delete(int) {}
namespace startupHealth {
void recovery(uint32_t, unsigned, int) {
    ++repairs;
    throw Exit::repair;
}
}
#include <C3Startup.h>
using namespace startupHealth;

static void fresh(bool ota = true) {
    rtc = {};
    clockMs = UINT32_MAX - 12000u;
    pendingImage = ota;
    previousImage = true;
    acceptFails = rollbackFails = timerFails = false;
    status = accepts = rolls = repairs = resetReason = 0;
}

static void boot(int reason = 0) {
    timer = 0;
    resetReason = reason;
    policy = Policy{};
    finished = false;
    begin();
}

template<typename F>
void expect(Exit expected, F action) {
    try {
        action();
        assert(false);
    } catch (Exit actual) {
        assert(actual == expected);
    }
}

static void healthy(unsigned seconds) {
    for (unsigned t = 0; t <= seconds; ++t) {
        service(true, t);
        clockMs += 1000;
    }
}

int main() {
    assert(verifyRollbackLater());
    static_assert(tickDelta(0u, UINT32_MAX) == 1u, "tick rollover");
    static_assert(tickDelta(42u, 43u) == UINT32_MAX, "longest unambiguous gap");
    // Exhaust every combination of stored count, armed, forced and timeout.
    for (uint32_t flags = 0; flags < 2048; ++flags) {
        for (Reset reason : {Reset::crash, Reset::software, Reset::cold, Reset::other}) {
            Record record{};
            record.store(17, flags);
            assert(record.check == (0x43BA719Du ^ 17u ^ flags));
            const bool sw = reason == Reset::software;
            const bool failed = (flags & Record::armed) &&
                (reason == Reset::crash || (sw && (flags & Record::timeout)));
            const unsigned inc = (flags & 255u) + 1;
            const unsigned count = failed ? (inc > 3 ? 3 : inc) : 0;
            const bool recover = count == 3 || (sw && (flags & Record::forced));
            assert(record.start(17, reason, true, true) == (recover ? Action::rollback : Action::watch));
            assert(record.flags == (Record::armed | count));
            record.store(17, flags);
            record.check ^= 1;
            assert(record.start(17, reason, true, true) == Action::watch);
            assert(record.flags == Record::armed);
        }
    }
    // The adapter must test the old gap before recording a late frame.
    for (const bool pending : {false, true}) {
        Policy monitor;
        const uint32_t startMs = UINT32_MAX - 5000u;
        const uint32_t windowMs = pending ? 30000u : 10000u;
        for (uint32_t ms = 0; ms < windowMs; ms += 1000) {
            assert(monitor.poll(startMs + ms, ms, true, pending, true) == Action::watch);
        }
        assert(monitor.poll(startMs + windowMs, windowMs - 1000, true, pending, true) == Action::watch);
        Policy late = monitor;
        assert(late.poll(startMs + windowMs + 4000, windowMs, true, pending, true) ==
               (pending ? Action::rollback : Action::repair));
        assert(monitor.poll(startMs + windowMs + 3999, windowMs, true, pending, true) ==
               (pending ? Action::accept : Action::stable));
    }
    fresh();
    boot();
    healthy(29);
    assert(!accepts && timer == 1);
    service(true, 30);
    service(true, 31);
    assert(accepts == 1 && timer == 0 && !rtc.flags);
    for (unsigned second = 0; second < 30; ++second) {
        fresh();
        boot();
        healthy(second);
        expect(Exit::rollback, [] { service(false, 42); });
        assert(!accepts && rolls == 1);
        fresh();
        boot();
        healthy(second);
        clockMs += 4000;
        expect(Exit::rollback, [] { service(true, 999); });
        assert(!accepts);
    }
    fresh();
    boot();
    acceptFails = true;
    expect(Exit::rollback, [] { healthy(30); });
    fresh();
    previousImage = false;
    boot();
    expect(Exit::restart, [] { service(false, 0); });
    expect(Exit::repair, [] { boot(ESP_RST_SW); });
    assert(!rolls && !accepts);
    fresh();
    rollbackFails = true;
    boot();
    expect(Exit::restart, [] { service(false, 0); });
    expect(Exit::repair, [] { boot(ESP_RST_SW); });
    fresh(false);
    boot();
    boot(ESP_RST_PANIC);
    boot(ESP_RST_TASK_WDT);
    expect(Exit::repair, [] { boot(ESP_RST_INT_WDT); });
    boot(ESP_RST_SW);
    assert(rtc.flags == Record::armed);
    boot(ESP_RST_WDT);
    boot(ESP_RST_PANIC);
    pendingImage = true;
    expect(Exit::rollback, [] { boot(ESP_RST_PANIC); });
    fresh(false);
    boot();
    for (int i = 0; i < 3; ++i) {
        expect(Exit::restart, [] { expire(nullptr); });
        if (i == 2) {
            expect(Exit::repair, [] { boot(ESP_RST_SW); });
        } else {
            boot(ESP_RST_SW);
        }
    }
    fresh(false);
    boot();
    boot(ESP_RST_WDT);
    boot(ESP_RST_WDT);
    ++image.app_elf_sha256[0];
    boot(ESP_RST_WDT);
    assert(rtc.flags == Record::armed);
    rtc.check ^= 1;
    boot(ESP_RST_WDT);
    assert(rtc.flags == Record::armed);
    healthy(10);
    assert(!accepts && !rtc.flags && !timer);
    fresh();
    timerFails = true;
    expect(Exit::repair, [] { boot(); });
    fresh();
    status = ESP_FAIL;
    expect(Exit::repair, [] { boot(); });
    std::puts("Startup health passed 30 fault offsets and 30 stalls plus reset and OTA failures");
}
