# DataGlove

Share four debounced Hall inputs, four retriggerable motor pulses and the existing 16-byte ESP-NOW layout. MainGlove samples locally, Sender also transmits, and Receiver consumes commands.

GloveState.h has no Arduino dependency. Sample every 10 ms and require more than 50 ms stable input. A rising edge triggers 100 ms of output. Four little-endian signed 32-bit fields must be zero or one. Invalid packets are discarded. The receiver coalesces pending high bits under a critical section, then performs GPIO writes in loop. Repeated active packets extend pulses. Radio registration failure leaves transmission disabled.

GloveIO.h owns fixed-size state. MainGlove and Sender retain the original ESP32 wiring including GPIO 22 and 23. Those are unavailable on the C3. Do not treat a successful C3 build as a usable wiring profile. The C3 receiver has outputs 3 through 6. Serial is 9600. Use appropriate external drivers.

Run node _tooling/test-modules.js glove and build all three roles. Verify channel, polarity, packet loss and actual pulse timing separately.
