#include <BleStream.cpp>
#include <HaxelBleClient.cpp>

int main() {
    HaxelBleClient controller;
    controller.begin();
    assert(beginStream());
    ble_gap_conn_desc desc{1};
    auto& link = NimBLEDevice::client;
    const char* message = R"({"type":"state","data":{"on":true}})";
    for (int cycle = 1; cycle <= 400; ++cycle) {
        assert(controller.startScan(2));
        scanCompleteCB({});
        link.online = false;
        assert(!controller.connectToUnit(0));
        assert(!streaming() && !controller.isConnected());
        // First outage lasts a month. The next 30 reconnects share one day.
        constexpr uint64_t dayMs = 86400000;
        uptime.advance(cycle == 1 ? 30 * dayMs : cycle <= 31 ? dayMs / 30 : dayMs);
        link.online = true;
        assert(controller.connectToUnit(0));
        assert(link.service.channel.writes == cycle);
        controller.pump();
        assert(!controller.state().valid);
        controller.onNotify(reinterpret_cast<const uint8_t*>(message), strlen(message));
        controller.pump();
        assert(controller.state().valid && controller.state().on);
        s_server->callbacks->onConnect(s_server, &desc);
        assert(!streaming());
        s_audioChar->callbacks->onSubscribe(s_audioChar, &desc, 1);
        assert(streaming());
        controller.onNotify(reinterpret_cast<const uint8_t*>(message), strlen(message));
        link.disconnect();
        controller.pump();
        s_server->callbacks->onDisconnect(s_server);
        assert(!controller.state().valid && !streaming());
        assert(NimBLEDevice::restarts == cycle);
    }
    assert(uptime.uptimeMs == 400ULL * 86400000);
    puts("BLE soak: 400 days, 400 explicit reconnects, sync requests and resubscriptions");
}
