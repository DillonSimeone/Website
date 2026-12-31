#pragma once
// Include once in the sketch translation unit, before product setup.
#include "StartupHealth.h"
#ifndef STARTUP_HEALTH_HOST
#include "C3RepairMode.h"
#include <esp_ota_ops.h>
#include <esp_timer.h>
#include <esp_idf_version.h>
#if ESP_IDF_VERSION_MAJOR >= 5
#include <esp_app_desc.h>
#endif

#endif

#ifndef CONFIG_BOOTLOADER_APP_ROLLBACK_ENABLE
#error "StartupHealth requires a rollback-capable C3 SDK"
#endif

// Override the Arduino core's weak pre-setup acceptance hook.
extern "C" bool verifyRollbackLater() {
    return true;
}

namespace startupHealth {
static RTC_NOINIT_ATTR Record rtc;
static Policy policy;
static esp_timer_handle_t deadline;
static bool pending;
static bool fallback;
static bool finished;

static void expire(void*) {
    rtc.store(rtc.image, rtc.flags | Record::timeout);
    esp_restart();
}

static void fail() {
    if (pending && fallback) {
        esp_ota_mark_app_invalid_rollback_and_reboot();
    }
    // Reset before entering repair so partially initialized drivers cannot run.
    rtc.store(rtc.image, Record::forced);
    esp_restart();
}

static __attribute__((noinline, optimize("Os"))) void begin() {
#if ESP_IDF_VERSION_MAJOR >= 5
    const auto* info = esp_app_get_description();
#else
    const auto* info = esp_ota_get_app_description();
#endif
    uint32_t id = 2166136261u;
    for (uint8_t byte : info->app_elf_sha256) {
        id = (id ^ byte) * 16777619u;
    }
    const auto why = esp_reset_reason();
    const bool crash = why == ESP_RST_PANIC || why == ESP_RST_WDT ||
        why == ESP_RST_TASK_WDT || why == ESP_RST_INT_WDT;
    const Reset reset = crash ? Reset::crash : why == ESP_RST_SW ? Reset::software : Reset::other;
    esp_ota_img_states_t state;
    const auto* running = esp_ota_get_running_partition();
    const esp_err_t result = running ? esp_ota_get_state_partition(running, &state) : ESP_FAIL;
    pending = result == ESP_OK && state == ESP_OTA_IMG_PENDING_VERIFY;
    fallback = pending && esp_ota_check_rollback_is_possible();
    const Action action = rtc.start(id, reset, pending, fallback);
    if (action == Action::rollback) {
        esp_ota_mark_app_invalid_rollback_and_reboot();
    }
    if (action != Action::watch || (result != ESP_OK && result != ESP_ERR_NOT_FOUND)) {
        recovery(id, rtc.flags & 255u, why);
    }
    esp_timer_create_args_t args{};
    args.callback = expire;
    args.name = "boot-health";
    if (esp_timer_create(&args, &deadline) != ESP_OK ||
        esp_timer_start_once(deadline, 60000000ULL) != ESP_OK) {
        recovery(id, 0, why);
    }
}

static void service(bool healthy, uint32_t progress) {
    if (finished) {
        return;
    }
    const Action action = policy.poll(millis(), progress, healthy, pending, fallback);
    if (action == Action::watch) {
        return;
    }
    if (action == Action::rollback || action == Action::repair) {
        fail();
    }
    if (action == Action::accept && esp_ota_mark_app_valid_cancel_rollback() != ESP_OK) {
        fail();
    }
    esp_timer_stop(deadline);
    esp_timer_delete(deadline);
    rtc.clear();
    finished = true;
}
}
