#include "HapticProtocol.h"
#include <assert.h>

int main() {
    const uint8_t packet[] = {
        'H', 'A', 'P', 'T', 'I', 'C',
        0, 0, 1, 1, 255, 123, 2, 128, 4, 3, 1, 5
    };
    HapticMessage message = {};
    assert(decodeHapticMessage(packet, sizeof(packet), message));
    assert(message.channels[0].dayTonPattern == 1);
    assert(message.channels[1].intensity == 255);
    assert(message.channels[2].mode == 2);
    assert(message.channels[3].dayTonPattern == 5);
    const uint8_t unrelated[18] = { 1 };
    assert(!decodeHapticMessage(unrelated, sizeof(unrelated), message));
    assert(!decodeHapticMessage(packet, 17, message));
    assert(!decodeHapticMessage(nullptr, 18, message));
    assert(memcmp(packet, &message, sizeof(message)) == 0);
}
