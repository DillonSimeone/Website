// Keep framework and local library discovery explicit for PlatformIO.
#include <WiFi.h>
#include <EspNowPeer.h>
#include <PiezoSender.h>

static const uint8_t receiverMac[] = {0xC8, 0xF0, 0x9E, 0xF2, 0xCA, 0x44};
static PiezoSender sender(receiverMac, 4);

void setup() {
    sender.begin();
}

void loop() {
    sender.poll(millis());
}
