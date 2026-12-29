#include "../../../PlatformIO/00_SharedCode/EspNowReceive/src/EspNowReceive.h"
#include "../../../PlatformIO/02_Audio_Haptics/WirelessHaptic/shared/HapticProtocol.h"
#include <assert.h>
#include <thread>

static espNowReceive::Latest<HapticMessage, decodeHapticMessage> inbox;
static int received = 0;

void dispatch(const uint8_t* mac, const uint8_t* data, int length) {
    assert(mac[0] == 42);
    ++received;
    inbox.receive(data, length);
}

int main() {
    const uint8_t mac[6] = {42};
#if TEST_IDF >= 5
    const Source info = {mac};
    const Source* source = &info;
#else
    const Source* source = mac;
#endif
    uint8_t frame[18] = {'H', 'A', 'P', 'T', 'I', 'C'};
    registerError = 103;
    assert(espNowReceive::listen<dispatch>() == 103 && !callback);
    registerError = 0;
    assert(espNowReceive::listen<dispatch>() == 0);
    callback(nullptr, frame, sizeof(frame));
    callback(source, nullptr, 1);
    callback(source, frame, 0);
    assert(received == 0);
    memset(frame + 6, 5, 12);
    callback(source, frame, sizeof(frame));
    memset(frame + 6, 7, 12);
    callback(source, frame, 17);
    assert(received == 2);
    assert(inbox.snapshot().channels[0].intensity == 5);
    std::thread producer([&]() {
        for (int i = 0; i < 10000; ++i) {
            memset(frame + 6, i & 255, 12);
            callback(source, frame, sizeof(frame));
        }
    });
    for (int i = 0; i < 10000; ++i) {
        const auto packet = inbox.snapshot();
        assert(packet.channels[0].mode == packet.channels[3].dayTonPattern);
    }
    producer.join();
    assert(inbox.snapshot().channels[0].mode == (9999 & 255));
}
