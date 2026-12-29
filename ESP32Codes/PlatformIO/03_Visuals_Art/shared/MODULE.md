# Brace input

BraceInput.h shares microphone capture and paired motor writes between ledbrace and MidiLedBrace. BraceLevel.h maps the first signed sample of each 64-sample block to PWM with thresholds 5 and 50 respectively.

Use 44.1 kHz left-channel 16-bit I2S, eight DMA buffers and a 128-byte local block. Clock and WS use 6 and 4. Data and SEL use 3 and 10 on C3, 16 and 17 on ESP32. Motors use 5 and 21 through drivers and LED data uses 7. Check UART conflicts before wiring GPIO 21. Failed startup leaves motors low. A short or timed-out read returns zero.

Run the reactive-leds fixture and compile both C3 environments. See ../../Modularization.md for bench checks.
