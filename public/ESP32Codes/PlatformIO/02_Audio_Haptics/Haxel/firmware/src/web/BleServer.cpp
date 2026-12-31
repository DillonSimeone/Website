#include <FieldTrace.h>
#include "BleServer.h"
#include "../core/StatusLed.h"

namespace haxel::web {

struct BleRxPacket {
    uint16_t len;
    char data[512];
};

static const char* HAXEL_SERVICE_UUID = "6e400001-b5a3-f393-e0a9-e50e24dcca9e";
static const char* RX_CHAR_UUID       = "6e400002-b5a3-f393-e0a9-e50e24dcca9e";
static const char* TX_CHAR_UUID       = "6e400003-b5a3-f393-e0a9-e50e24dcca9e";

bool BleServer::begin(core::Engine* engine, Config* config, StatusLed* statusLed) {
    engine_ = engine;
    config_ = config;
    statusLed_ = statusLed;

    // Same identity as the WiFi SoftAP SSID (Config::generateApSsid_ / apSsid).
    String devName = config->apSsid();
    if (devName.isEmpty()) {
        devName = "Haxel";
    }

    // Web Bluetooth UI filters on namePrefix: 'Haxel' (case-sensitive).
    if (devName == "haxel") {
        devName = "Haxel";
    } else if (!devName.startsWith("Haxel")) {
        devName = "Haxel-" + devName;
    }

    C3_TRACE(Serial.println("\n=============================================="));
    C3_TRACE(Serial.println("[System] BLUETOOTH LOW ENERGY (BLE) MODE ENABLED"));
    C3_TRACE(Serial.printf("[System] Advertising BLE Device Name: '%s'\n", devName.c_str()));
    C3_TRACE(Serial.println("==============================================\n"));

    if (!rxQueue_) {
        rxQueue_ = xQueueCreate(8, sizeof(BleRxPacket));
    }
#if HAXEL_BLE_V4
    BTStatus initStatus = BLE.begin(devName);
    if (!initStatus) {
        C3_TRACE(Serial.printf("[BLE] BLE.begin('%s') failed: %s\n", devName.c_str(), initStatus.toString()));
        return false;
    }
    BTStatus mtuStatus = BLE.setMTU(512);
    if (!mtuStatus) {
        C3_TRACE(Serial.printf("[BLE] BLE.setMTU(512) warning: %s\n", mtuStatus.toString()));
    }
    server_ = BLE.createServer();
    if (!server_) {
        C3_TRACE(Serial.println("[BLE] BLE.createServer() failed"));
        return false;
    }
    server_.onConnect([this](BLEServer, const BLEConnInfo&) {
        this->handleConnect_();
    });
    server_.onDisconnect([this](BLEServer, const BLEConnInfo&, uint8_t) {
        this->handleDisconnect_();
    });

    BLEService svc = server_.createService(BLEUUID(HAXEL_SERVICE_UUID));
    if (!svc) {
        C3_TRACE(Serial.println("[BLE] server.createService() failed"));
        return false;
    }

    txChar_ = svc.createCharacteristic(
        BLEUUID(TX_CHAR_UUID),
        BLEProperty::Notify,
        BLEPermission::None
    );
    if (!txChar_) {
        C3_TRACE(Serial.println("[BLE] createCharacteristic(TX) failed"));
        return false;
    }

    rxChar_ = svc.createCharacteristic(
        BLEUUID(RX_CHAR_UUID),
        BLEProperty::Write | BLEProperty::WriteNR,
        BLEPermission::WriteOpen
    );
    if (!rxChar_) {
        C3_TRACE(Serial.println("[BLE] createCharacteristic(RX) failed"));
        return false;
    }
    rxChar_.onWrite([this](BLECharacteristic chr, const BLEConnInfo&) {
        this->handleWrite_(chr);
    });

    BTStatus srvStatus = server_.start();
    if (!srvStatus) {
        C3_TRACE(Serial.printf("[BLE] server.start() failed: %s\n", srvStatus.toString()));
        return false;
    }

    BLEAdvertising adv = BLE.getAdvertising();
    adv.addServiceUUID(BLEUUID(HAXEL_SERVICE_UUID));
    BTStatus advStatus = adv.start();
    if (!advStatus) {
        C3_TRACE(Serial.printf("[BLE] adv.start() failed: %s\n", advStatus.toString()));
        return false;
    }
    C3_TRACE(Serial.printf("[BLE] Server started & advertising as '%s'\n", BLE.getDeviceName().c_str()));
#else
    BLEDevice::init(devName.c_str());
    BLEDevice::setMTU(512);
    pServer_ = BLEDevice::createServer();
    if (!pServer_) return false;
    pServer_->setCallbacks(this);

    BLEService* pService = pServer_->createService(HAXEL_SERVICE_UUID);
    if (!pService) return false;

    pTxCharacteristic_ = pService->createCharacteristic(
        TX_CHAR_UUID,
        BLECharacteristic::PROPERTY_NOTIFY
    );
    pTxCharacteristic_->addDescriptor(new BLE2902());

    pRxCharacteristic_ = pService->createCharacteristic(
        RX_CHAR_UUID,
        BLECharacteristic::PROPERTY_WRITE | BLECharacteristic::PROPERTY_WRITE_NR
    );
    pRxCharacteristic_->setCallbacks(this);

    pService->start();

    BLEAdvertising* pAdvertising = BLEDevice::getAdvertising();
    pAdvertising->addServiceUUID(HAXEL_SERVICE_UUID);
    pAdvertising->setScanResponse(true);
    pAdvertising->setMinPreferred(0x06);  // helper for iPhone connections
    pAdvertising->setMinPreferred(0x12);
    BLEDevice::startAdvertising();
#endif
    if (statusLed_) statusLed_->apMode();

    log_i("BLE Server started. Advertising as '%s'", devName.c_str());
    return true;
}

void BleServer::stop() {
#if HAXEL_BLE_V4
    BLE.end(true);
    server_ = BLEServer();
    txChar_ = BLECharacteristic();
    rxChar_ = BLECharacteristic();
#else
    // BLE stop procedures if needed.
    BLEDevice::deinit(true);
    pServer_ = nullptr;
    pTxCharacteristic_ = nullptr;
    pRxCharacteristic_ = nullptr;
#endif
    upload_.reset();
    deviceConnected_ = false;
    configSyncPending_ = false;
    stateSyncPending_ = false;
    advRestartPending_ = false;
    if (rxQueue_) {
        vQueueDelete(rxQueue_);
        rxQueue_ = nullptr;
    }
}

#if HAXEL_BLE_V4
void BleServer::handleConnect_() {
#else
void BleServer::onConnect(BLEServer* pServer) {
#endif
    deviceConnected_ = true;
    stateSyncPending_ = true;
    binsSyncPending_ = true;
    disconnectCleanupPending_ = false;
    log_i("BLE client connected");
    // Deferred to housekeepingTask via pump() — never notify() inside Bluedroid callback!
}

#if HAXEL_BLE_V4
void BleServer::handleDisconnect_() {
#else
void BleServer::onDisconnect(BLEServer* pServer) {
#endif
    deviceConnected_ = false;
    configSyncPending_ = false;
    stateSyncPending_ = false;
    binsSyncPending_ = false;
    disconnectCleanupPending_ = true;
    advRestartAtMs_ = millis() + 250;
    advRestartPending_ = true;
    log_i("BLE client disconnected");
    // Restart advertising & reset upload state via housekeepingTask pump().
}

void BleServer::enqueueWrite_(const void* data, size_t len) {
    // Keep JSON parsing, config writes and notifications off the BLE callback stack.
    static BleRxPacket packet;
    if (!data || !rxQueue_ || len == 0 || len >= sizeof(packet.data)) {
        return;
    }
    memcpy(packet.data, data, len);
    packet.data[len] = '\0';
    packet.len = static_cast<uint16_t>(len);
    xQueueSend(rxQueue_, &packet, 0);
}

#if HAXEL_BLE_V4
void BleServer::handleWrite_(BLECharacteristic chr) {
    size_t len = 0;
    const uint8_t* raw = chr.getValue(&len);
    enqueueWrite_(raw, len);
}
#else
void BleServer::onWrite(BLECharacteristic* pCharacteristic) {
    auto value = pCharacteristic->getValue();
    enqueueWrite_(value.c_str(), value.length());
}
#endif

void BleServer::pump() {
    if (disconnectCleanupPending_) {
        disconnectCleanupPending_ = false;
        configWriteInProgress_ = false;
        configWriteNeedsReboot_ = false;
        pendingKnobCount_ = 0;
        pendingKnobsUpdated_ = false;
        upload_.reset();
        if (statusLed_) statusLed_->apMode();
    }
    if (advRestartPending_ && (int32_t)(millis() - advRestartAtMs_) >= 0) {
        advRestartPending_ = false;
        if (rxQueue_) {
            xQueueReset(rxQueue_);
        }
#if HAXEL_BLE_V4
        if (server_ && !deviceConnected_) {
            server_.startAdvertising();
            log_i("BLE restarted advertising");
        }
#else
        if (pServer_ && !deviceConnected_) {
            pServer_->startAdvertising();
            log_i("BLE restarted advertising");
        }
#endif
    }
    if (!deviceConnected_) return;
    if (statusLed_ && stateSyncPending_) {
        statusLed_->connected();
    }
    if (rxQueue_) {
        BleRxPacket pkt;
        while (xQueueReceive(rxQueue_, &pkt, 0) == pdTRUE) {
            processWrite_(pkt.data, pkt.len);
        }
    }
    if (configSyncPending_) {
        configSyncPending_ = false;
        broadcastConfig();
    }
    if (binsSyncPending_) {
        binsSyncPending_ = false;
        broadcastBins();
    }
    if (stateSyncPending_) {
        stateSyncPending_ = false;
        broadcastState();
        broadcastChannels();
    }
}

} // namespace haxel::web
