# Star audio

Capture right-channel I2S and derive peak frequency and magnitude for the four CymaSpace star experiments. Peak.h preserves the original 19 Hz integer bins, tie handling and distinct color curves.

StarAudio.h owns two 512-double arrays (8192 bytes), a 1024-byte local capture block and arduinoFFT. Call begin once with four DMA buffers (six in Prototype 3). Failed initialization logs once and short reads skip the frame. Wire BCLK, WS and data to 3, 4 and 5 on C3 or 23, 4 and 22 on ESP32. Strap the microphone for right-channel output. LED data uses GPIO 6.

Run the reactive-leds host fixture and compile the four esp32c3 targets. See ../../../Modularization.md for the output modes and bench checks.
