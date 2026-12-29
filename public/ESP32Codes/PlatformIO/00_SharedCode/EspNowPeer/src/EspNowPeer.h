#pragma once

#include <esp_now.h>
#include <string.h>

namespace espNowPeer {

// A zero channel follows the station's current channel.
inline esp_err_t addStationPeer(const uint8_t (&address)[6], uint8_t channel = 0) {
    esp_now_peer_info_t peer = {};
    memcpy(peer.peer_addr, address, sizeof(address));
    peer.ifidx = WIFI_IF_STA;
    peer.channel = channel;
    peer.encrypt = false;
    return esp_now_add_peer(&peer);
}

} // namespace espNowPeer
