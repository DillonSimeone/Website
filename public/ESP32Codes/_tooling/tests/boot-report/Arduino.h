#pragma once
#include <cstdint>
#include <cstdio>
#include <cassert>

#define CONFIG_IDF_TARGET_ESP32C3 1

struct TestSerial {
    bool attached = false;
    explicit operator bool() const {
        return attached;
    }
    void write(const uint8_t* data, size_t size) {
        assert(attached);
        std::fwrite(data, 1, size, stdout);
    }
} Serial;
