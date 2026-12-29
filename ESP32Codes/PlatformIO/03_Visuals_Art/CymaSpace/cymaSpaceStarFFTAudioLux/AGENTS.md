# Audio Reactivity with CymaSpace Star

## Overview
A core component of the CymaSpace project that visualizes environmental audio using a large star-shaped LED array. It uses Fast Fourier Transform (FFT) to process audio and map it to colors.

## Hardware Setup
*   **Microcontroller:** ESP32
*   **Microphone:** Right-channel I2S. Use BCLK/WS/data 3/4/5 on C3 or 23/4/22 on classic ESP32. Strap SEL for right-channel capture.
*   **LED Strip:** WS2812B (Pin 6, 150 LEDs).

## Key Features
*   **Frequency-to-Hue Mapping:** Uses the `arduinoFFT` library to identify the peak frequency and maps it to the 0-255 hue range.
*   **Amplitude-to-Brightness:** Maps the magnitude of the peak frequency to LED brightness for a dynamic, "pulsing" effect.
*   **Sample Rate:** Operates at 10kHz sampling for efficient but effective frequency detection.


The main sketch shares ../shared/StarAudio.h and Peak.h with the other three star sketches. Preserve one capture per pixel when comparing this historical effect. See ../../../Modularization.md for the C3 resource comparison and bench checks.
