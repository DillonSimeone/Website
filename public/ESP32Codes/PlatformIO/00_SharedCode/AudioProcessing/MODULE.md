# AudioProcessing

Measure RMS and peak, smooth an envelope and prepare a DC-corrected FFT window. These C++11 helpers operate on caller-owned data without allocating buffers.

## Interface

Include AudioProcessing.h. alignedSample shifts signed 32-bit I2S slots right by 14 bits. It does not normalize the result. levels takes a sample count and a callable returning one float for an index. An empty window produces zero RMS and peak. smooth selects attack for rising values and release otherwise. The caller chooses gain and coefficients.

appendSlots accepts between one sample and a full window. Invalid input returns false without changing the history. centerForFft fills separate real and imaginary arrays of the same size and returns mean absolute deviation. None of these helpers starts a driver or chooses FFT bands.

## Consumers and verification

- INMP411sanitytest/hardcoded measures the actual number of complete slots read.
- WirelessHaptic leader slides a 128-sample window by the actual read length. The usual block is 64 samples. A short read no longer introduces uninitialized data.
- Both Haxel C3 variants preserve the 512-sample window, gain and attack/release values in AudioAnalyzer.

Run _tooling/module-test.cpp with a C++11 host compiler. Check the [C3 comparison](../C3-comparison.md) for static costs. Measure latency, gain, DMA underruns and task stack headroom on a real microphone before promotion.
