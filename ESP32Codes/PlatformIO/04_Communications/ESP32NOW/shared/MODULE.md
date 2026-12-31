# Piezo sender

Both ESP32NOW sender entries use the same sampling policy and station transport. Both select this directory with src_dir = ../shared. The entry point owns one receiver address and GPIO 4 input. Keep both project paths and environment names stable.

Include PiezoSender.h from shared/main.cpp. Keep WiFi.h and EspNowPeer.h visible to PlatformIO in the entry point. The receiver array must outlive the sender. Begin once, then poll with millis(). The unsigned timer samples every 100 ms. An absolute change of at least 50 counts from the last attempted transmission sends one native ESP32 int. An attempted send advances the reference even on a queue error. No encryption, retransmission or delivery confirmation is implied.

The sender remains idle after initialization failure. It uses fixed scalar state and the framework radio buffers. Both C3 builds measured 696712 bytes of flash and 37436 bytes of static RAM. Run node _tooling/test-modules.js piezo and rebuild both senders. Check peer delivery on hardware before release.
