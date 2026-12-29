#pragma once
#include <stdint.h>
using esp_err_t = int;
#if TEST_IDF >= 5
struct esp_now_recv_info_t {
    const uint8_t* src_addr;
};
using Source = esp_now_recv_info_t;
#else
using Source = uint8_t;
#endif

using Callback = void (*)(const Source*, const uint8_t*, int);
static Callback callback;
static esp_err_t registerError;
inline esp_err_t esp_now_register_recv_cb(Callback fn) {
    if (registerError) {
        return registerError;
    }
    callback = fn;
    return 0;
}
