#pragma once
#include <arduinoFFT.h>
#include <cmath>
#include <cstring>
#include <cstdint>

namespace audio {

constexpr int   SAMPLE_RATE      = 16000;
constexpr int   FFT_N            = 256;
constexpr int   BAND_COUNT       = 8;
constexpr float DC_BLOCK         = 0.997f;   // HPF to kill DC offset from MAX4466
constexpr float ANALOG_MAD_SCALE = 8.0f;     // Matches DeafDoorbell's 0..30000 MAD scale

// Band edges as FFT bin indices. With 16 kHz / 256 = 62.5 Hz/bin, this gives:
//   0: 62-187 Hz, 1: 187-375, 2: 375-687, 3: 687-1250,
//   4: 1250-2375, 5: 2375-4500, 6: 4500-7500, 7: 7500-8000
static const uint8_t kBandEdge[BAND_COUNT + 1] =
    { 1, 3, 6, 11, 20, 38, 72, 120, 128 };

struct Snap {
    float vu      = 0.0f;
    float peak    = 0.0f;
    float pitch   = 0.0f;
    float beat    = 0.0f;
    float mad     = 0.0f;
    float madPeak = 0.0f;
    int   rawAdc  = 0;
    float bands[BAND_COUNT] = {0};
    float hz[BAND_COUNT] = {0};
    float magnitudes[BAND_COUNT] = {0};
    uint32_t sequence = 0;
};

static float vReal[FFT_N];
static float vImag[FFT_N];
static ArduinoFFT<float> g_fft(vReal, vImag, FFT_N, (float)SAMPLE_RATE);

// Input is aligned 24-bit I2S in 32-bit slots. Preserve DC history between blocks.
static float normalizeBlock(const int32_t* i2sBuf, float* out, float& dcState, float gain) {
    float madSum = 0.0f;
    for (int i = 0; i < FFT_N; i++) {
        float s = (float)(i2sBuf[i] >> 8);        // -2^23..2^23
        float x = s - dcState;
        dcState = dcState + (1.0f - DC_BLOCK) * x;
        float norm = x * (1.0f / 8388608.0f);    // → ~[-1, 1]
        out[i] = norm;
        madSum += fabsf(norm) * 2048.0f;
    }
    return (madSum / (float)FFT_N) * ANALOG_MAD_SCALE * gain;
}

struct Analysis {
    float bandsSmoothed[BAND_COUNT] = {0};
    float vuSmoothed  = 0.0f;
    float madSmoothed = 0.0f;
    float peakLevel   = 0.0f;
    float beatLevel   = 0.0f;
    float prevVU      = 0.0f;

    // vReal holds one normalized block and is overwritten by the FFT.
    void process(Snap& frame, float rawMad, int lastAdc, float dt, float gain, float smoothing) {
        if (rawMad > 65000.0f) rawMad = 65000.0f;

        // FFT setup: imag = 0, then window/compute/magnitudes.
        memset(vImag, 0, sizeof(vImag));
        g_fft.windowing(FFTWindow::Hamming, FFTDirection::Forward);
        g_fft.compute(FFTDirection::Forward);
        g_fft.complexToMagnitude();

        float bandsNew[BAND_COUNT], hz[BAND_COUNT], magnitudes[BAND_COUNT];
        float bandSum = 0;
        int   bandPeakIdx = 0;
        float bandPeak    = 0;
        for (int b = 0; b < BAND_COUNT; b++) {
            int  a = kBandEdge[b], z = kBandEdge[b+1];
            float sum = 0;
            int strongest = a;
            for (int k = a; k < z; k++) {
                sum += vReal[k];
                if (vReal[k]>vReal[strongest]) strongest = k;
            }
            hz[b] = strongest * ((float)SAMPLE_RATE / FFT_N);
            magnitudes[b] = vReal[strongest];
            float mag = sum / (float)(z - a);
            // Samples are normalized in [-1, 1], so scale normalized FFT magnitudes into usable curves.
            float shaped = log1pf(mag * 0.85f) * gain;
            if (shaped < 0) shaped = 0;
            if (shaped > 1) shaped = 1;
            bandsNew[b] = shaped;
            bandSum += shaped;
            if (shaped > bandPeak) { bandPeak = shaped; bandPeakIdx = b; }
        }

        float vuNew = bandSum / (float)BAND_COUNT;
        float pitchNew = (float)bandPeakIdx / (float)(BAND_COUNT - 1);

        // EMA smoothing (smoothing in 0..0.95).
        float a = smoothing;
        if (a < 0) a = 0; if (a > 0.95f) a = 0.95f;
        float oneMinusA = 1.0f - a;
        for (int b = 0; b < BAND_COUNT; b++) {
            bandsSmoothed[b] = bandsSmoothed[b] * a + bandsNew[b] * oneMinusA;
        }
        vuSmoothed  = vuSmoothed  * a + vuNew  * oneMinusA;
        madSmoothed = madSmoothed * 0.45f + rawMad * 0.55f;

        // Peak with dt-scaled slow decay.
        if (vuSmoothed > peakLevel) peakLevel = vuSmoothed;
        else                        peakLevel *= expf(-dt * 2.5f);

        // Beat: trigger when level rises sharply, then decay quickly (dt-scaled).
        float dv = vuSmoothed - prevVU;
        if (dv > 0.08f) beatLevel = 1.0f;
        else            beatLevel *= expf(-dt * 8.0f);
        prevVU = vuSmoothed;
        frame.vu     = vuSmoothed;
        frame.peak   = peakLevel;
        frame.pitch  = pitchNew;
        frame.beat   = beatLevel;
        ++frame.sequence;
        memcpy(frame.hz,hz,sizeof(hz));
        memcpy(frame.magnitudes,magnitudes,sizeof(magnitudes));
        frame.mad    = madSmoothed;
        frame.rawAdc = lastAdc;
        if (rawMad > frame.madPeak) frame.madPeak = rawMad;
        for (int b = 0; b < BAND_COUNT; b++) frame.bands[b] = bandsSmoothed[b];
    }
};

} // namespace audio
