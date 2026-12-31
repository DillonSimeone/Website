#pragma once
#include "Arduino.h"
#include <list>

// Single-threaded callback harness. A queue owns copies like FreeRTOS.
struct Queue {
    size_t capacity;
    size_t width;
    std::deque<std::vector<uint8_t>> items;
};
using QueueHandle_t = Queue*;
inline Queue* xQueueCreate(size_t capacity, size_t width) {
    static std::list<Queue> queues;
    queues.push_back({capacity, width, {}});
    return &queues.back();
}
inline void xQueueReset(Queue* q) { q->items.clear(); }
inline bool xQueueSend(Queue* q, const void* item, int) {
    if (q->items.size() == q->capacity) {
        return false;
    }
    auto bytes = static_cast<const uint8_t*>(item);
    q->items.emplace_back(bytes, bytes + q->width);
    return true;
}
inline bool xQueueReceive(Queue* q, void* out, int) {
    if (q->items.empty()) {
        return false;
    }
    memcpy(out, q->items.front().data(), q->width);
    q->items.pop_front();
    return true;
}
enum { portMAX_DELAY, ESP_PWR_LVL_P9, pdPASS = 1, pdTRUE = 1 };
inline int xTaskCreate(void (*)(void*), const char*, int, void*, int, void*) { return pdPASS; }

struct NimBLEAddress {
    String toString() const { return "fixture"; }
    bool operator==(const NimBLEAddress&) const { return true; }
};
struct NimBLEUUID {
    explicit NimBLEUUID(const char*) {}
};
struct NimBLEAdvertisedDevice {
    String getName() { return "Haxel"; }
    bool isAdvertisingService(NimBLEUUID) { return true; }
    NimBLEAddress getAddress() { return {}; }
    int getRSSI() { return -42; }
};
struct NimBLEScanResults {
    int getCount() { return 1; }
    NimBLEAdvertisedDevice getDevice(int) { return {}; }
};
struct NimBLEScan {
    void setActiveScan(bool) {}
    void setDuplicateFilter(bool) {}
    void setMaxResults(int) {}
    void setInterval(int) {}
    void setWindow(int) {}
    void clearResults() {}
    void stop() {}
    bool start(int, void (*)(NimBLEScanResults), bool) { return true; }
};
struct NimBLEClient;
struct NimBLEClientCallbacks {
    virtual void onConnect(NimBLEClient*) = 0;
    virtual void onDisconnect(NimBLEClient*) = 0;
};
struct NimBLERemoteCharacteristic {
    int writes = 0;
    bool canNotify() { return true; }
    template<class F> bool subscribe(bool, F) { return true; }
    void writeValue(const uint8_t*, size_t, bool) { ++writes; }
};
struct NimBLERemoteService {
    NimBLERemoteCharacteristic channel;
    NimBLERemoteCharacteristic* getCharacteristic(const char*) { return &channel; }
};
struct NimBLEClient {
    NimBLEClientCallbacks* callbacks{};
    NimBLERemoteService service;
    bool online = false;
    bool connected = false;
    void setClientCallbacks(NimBLEClientCallbacks* value, bool) { callbacks = value; }
    void updateConnParams(int, int, int, int) {}
    void setConnectTimeout(int) {}
    bool connect(NimBLEAddress) {
        connected = online;
        return connected;
    }
    bool isConnected() { return connected; }
    void disconnect() {
        connected = false;
        callbacks->onDisconnect(this);
    }
    NimBLERemoteService* getService(const char*) { return &service; }
};

struct ble_gap_conn_desc { int conn_handle; };
struct NimBLEServer;
struct NimBLEServerCallbacks {
    virtual void onConnect(NimBLEServer*, ble_gap_conn_desc*) = 0;
    virtual void onDisconnect(NimBLEServer*) = 0;
};
struct NimBLECharacteristic;
struct NimBLECharacteristicCallbacks {
    virtual void onSubscribe(NimBLECharacteristic*, ble_gap_conn_desc*, uint16_t) = 0;
};
namespace NIMBLE_PROPERTY {
constexpr int NOTIFY = 1;
}
struct NimBLECharacteristic {
    NimBLECharacteristicCallbacks* callbacks{};
    void setCallbacks(NimBLECharacteristicCallbacks* value) { callbacks = value; }
    void setValue(uint8_t*, size_t) {}
    void notify() {}
};
struct NimBLEService {
    NimBLECharacteristic audio;
    NimBLECharacteristic* createCharacteristic(const char*, int) { return &audio; }
    void start() {}
};
struct NimBLEServer {
    NimBLEService service;
    NimBLEServerCallbacks* callbacks{};
    void setCallbacks(NimBLEServerCallbacks* value) { callbacks = value; }
    NimBLEService* createService(const char*) { return &service; }
    void updateConnParams(int, int, int, int, int) {}
};
struct NimBLEAdvertising {
    void addServiceUUID(const char*) {}
    void setScanResponse(bool) {}
    void setMinPreferred(int) {}
    void setMaxPreferred(int) {}
    void start() {}
};
namespace NimBLEDevice {
inline NimBLEClient client;
inline NimBLEServer server;
inline NimBLEAdvertising advertising;
inline NimBLEScan scan;
inline int restarts = 0;
inline void init(const char*) {}
inline void setMTU(int) {}
inline void setPower(int) {}
inline NimBLEScan* getScan() { return &scan; }
inline NimBLEClient* createClient() { return &client; }
inline NimBLEServer* createServer() { return &server; }
inline NimBLEAdvertising* getAdvertising() { return &advertising; }
inline NimBLEAddress getAddress() { return {}; }
inline void startAdvertising() { ++restarts; }
}
