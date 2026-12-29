#pragma once

#include <esp_now.h>
#include <esp_idf_version.h>
#include <freertos/FreeRTOS.h>
#include <type_traits>

namespace espNowReceive {

// IDF 5 passes metadata instead of the IDF 4 source address.
using Handler = void (*)(const uint8_t*, const uint8_t*, int);

template<Handler handle>
inline esp_err_t listen() {
#if ESP_IDF_VERSION >= ESP_IDF_VERSION_VAL(5, 0, 0)
    return esp_now_register_recv_cb([](const esp_now_recv_info_t* info, const uint8_t* data, int length) {
        if (info && info->src_addr && data && length > 0) {
            handle(info->src_addr, data, length);
        }
    });
#else
    return esp_now_register_recv_cb([](const uint8_t* mac, const uint8_t* data, int length) {
        if (mac && data && length > 0) {
            handle(mac, data, length);
        }
    });
#endif
}

// Latest state wins. For event streams that must not drop frames use a FIFO.
template<typename Packet, bool (*decode)(const uint8_t*, int, Packet&)>
class Latest {
    static_assert(std::is_trivially_copyable<Packet>::value, "Packets must own their bytes");
    portMUX_TYPE lock_ = portMUX_INITIALIZER_UNLOCKED;
    Packet current_ = {};

public:
    bool receive(const uint8_t* data, int length) {
        Packet next = {};
        if (!decode(data, length, next)) {
            return false;
        }
        portENTER_CRITICAL(&lock_);
        current_ = next;
        portEXIT_CRITICAL(&lock_);
        return true;
    }

    Packet snapshot() {
        portENTER_CRITICAL(&lock_);
        const Packet copy = current_;
        portEXIT_CRITICAL(&lock_);
        return copy;
    }
};

} // namespace espNowReceive
