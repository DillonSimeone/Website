#pragma once
#include <driver/spi_master.h>
#include <esp_heap_caps.h>
#include "Ws2812Dma.h"

namespace pixelDma {
static spi_device_handle_t strip = nullptr;
static uint8_t* buffer = nullptr;

// Allocate once. The live count can grow or shrink while the portal is active.
static bool begin(int pin) {
    constexpr size_t capacity = frameBytes(MAX_PIXELS);
    buffer = static_cast<uint8_t*>(heap_caps_malloc(capacity, MALLOC_CAP_DMA | MALLOC_CAP_INTERNAL));
    if (!buffer) {
        return false;
    }
    spi_bus_config_t bus = {};
    bus.mosi_io_num = pin;
    bus.miso_io_num = -1;
    bus.sclk_io_num = -1;
    bus.quadwp_io_num = -1;
    bus.quadhd_io_num = -1;
    bus.max_transfer_sz = capacity;
    if (spi_bus_initialize(SPI2_HOST, &bus, SPI_DMA_CH_AUTO) == ESP_OK) {
        spi_device_interface_config_t config = {};
        config.clock_speed_hz = clockHz;
        config.spics_io_num = -1;
        config.queue_size = 1;
        config.flags = SPI_DEVICE_HALFDUPLEX;
        if (spi_bus_add_device(SPI2_HOST, &config, &strip) == ESP_OK) {
            return true;
        }
        spi_bus_free(SPI2_HOST);
    }
    heap_caps_free(buffer);
    buffer = nullptr;
    return false;
}

static esp_err_t send(const uint8_t* grb, int count) {
    if (!strip || !buffer || !grb || count < 1 || count > MAX_PIXELS) {
        return ESP_ERR_INVALID_ARG;
    }
    encode(grb, count, buffer);
    spi_transaction_t frame = {};
    frame.length = frameBytes(count) * 8;
    frame.tx_buffer = buffer;
    return spi_device_transmit(strip, &frame);
}
}
