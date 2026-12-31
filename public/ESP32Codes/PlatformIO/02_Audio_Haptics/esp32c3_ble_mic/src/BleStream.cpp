#include "../../../00_SharedCode/StartupHealth/src/FieldTrace.h"
#include <Arduino.h>
#include <BleNotifications.h>
#include <NimBLEDevice.h>
#include "BleStream.h"

static constexpr size_t   PKT_QUEUE_LEN    = 24;    // ~720 ms jitter buffer
// --- BLE UUIDs ---
static constexpr const char* BLE_DEVICE_NAME = "C3-BLE-MIC";
static constexpr const char* SERVICE_UUID    = "12345678-1234-5678-1234-56789abcdef0";
static constexpr const char* AUDIO_CHAR_UUID = "12345678-1234-5678-1234-56789abcdef1";

static constexpr uint16_t requestedMtu = 255;
static_assert(sizeof(AdpcmPacket) <= bleNotifications::capacity(requestedMtu), "ADPCM packet exceeds requested MTU");

static QueueHandle_t         s_pktQueue      = nullptr;
static NimBLEServer*         s_server        = nullptr;
static NimBLECharacteristic* s_audioChar     = nullptr;
static volatile bool         s_bleConnected  = false;
static volatile bool         s_notifyEnabled = false;

// --- BLE Callbacks ---
class ServerCallbacks : public NimBLEServerCallbacks {
    void onConnect(NimBLEServer* pServer, ble_gap_conn_desc* desc) override {
        s_bleConnected = true;
        // Request fast connection interval: 7.5 ms - 15 ms (units of 1.25 ms)
        pServer->updateConnParams(desc->conn_handle, 6, 12, 0, 100);
        C3_TRACE(Serial.printf("BLE connected, handle=%d\n", desc->conn_handle));
    }

    void onDisconnect(NimBLEServer* pServer) override {
        s_bleConnected = false;
        s_notifyEnabled = false;
        C3_TRACE(Serial.println("BLE disconnected, restarting advertising"));
        NimBLEDevice::startAdvertising();
    }
};

class CharCallbacks : public NimBLECharacteristicCallbacks {
    void onSubscribe(NimBLECharacteristic* pCharacteristic, ble_gap_conn_desc* desc, uint16_t subValue) override {
        s_notifyEnabled = bleNotifications::subscribed(subValue);
        C3_TRACE(Serial.printf("BLE subscribe: subValue=%u, notifyEnabled=%d\n", subValue, s_notifyEnabled ? 1 : 0));
    }
};

// --- BLE Notification TX Task ---
static void bleTxTask(void* arg) {
    AdpcmPacket pkt;
    while (true) {
        if (xQueueReceive(s_pktQueue, &pkt, portMAX_DELAY) == pdTRUE) {
            if (s_bleConnected && s_notifyEnabled && s_audioChar != nullptr) {
                bleNotifications::publish(*s_audioChar, reinterpret_cast<uint8_t*>(&pkt), sizeof(AdpcmPacket));
            }
        }
    }
}

bool streaming() {
    return s_bleConnected && s_notifyEnabled;
}

void enqueuePacket(const AdpcmPacket& packet) {
    xQueueSend(s_pktQueue, &packet, 0);
}

bool beginStream() {
    s_pktQueue = xQueueCreate(PKT_QUEUE_LEN, sizeof(AdpcmPacket));
    if (!s_pktQueue) {
        return false;
    }
    NimBLEDevice::init(BLE_DEVICE_NAME);
    NimBLEDevice::setMTU(requestedMtu);
    NimBLEDevice::setPower(ESP_PWR_LVL_P9);

    s_server = NimBLEDevice::createServer();
    s_server->setCallbacks(new ServerCallbacks());

    NimBLEService* pService = s_server->createService(SERVICE_UUID);
    s_audioChar = pService->createCharacteristic(
        AUDIO_CHAR_UUID,
        NIMBLE_PROPERTY::NOTIFY
    );
    s_audioChar->setCallbacks(new CharCallbacks());
    pService->start();

    NimBLEAdvertising* pAdv = NimBLEDevice::getAdvertising();
    pAdv->addServiceUUID(SERVICE_UUID);
    pAdv->setScanResponse(true);
    pAdv->setMinPreferred(0x06);
    pAdv->setMaxPreferred(0x0C);
    pAdv->start();

    C3_TRACE(Serial.printf("BLE advertising started as %s (MAC=%s)\n",
                  BLE_DEVICE_NAME, NimBLEDevice::getAddress().toString().c_str()));

    return xTaskCreate(bleTxTask, "ble_tx", 4096, nullptr, 3, nullptr) == pdPASS;
}
