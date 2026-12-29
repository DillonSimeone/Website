#pragma once

#include <AudioProcessing.h>
#include <arduinoFFT.h>
#include "LeaderConfig.h"
#include "HapticProtocol.h"

class LeaderEngine {
public:
    static constexpr size_t window = 128;
    static constexpr uint32_t sampleRateHz = 16000;
    float currentMAD = 0;
    float levelLP = 0;
    float currentFreq = 0;
    float bassEnergy = 0;
    float midEnergy = 0;
    float trebleEnergy = 0;

    bool process(const int32_t* slots, size_t count, uint32_t nowMs,
                 const Config& config, HapticMessage& packet) {
        if (!audioProcessing::appendSlots(rawSamples, slots, count)) {
            return false;
        }
        currentMAD = audioProcessing::centerForFft(rawSamples, real, imag) * config.micGain;
        analyze(config);
        levelLP = audioProcessing::smooth(levelLP, currentMAD, config.motorSmooth, config.motorSmooth);
        if (levelLP > 0 && currentMAD > levelLP * config.transientThreshold) {
            transientEndMs = nowMs + config.patternDurationMs;
        }
        pack(config, nowMs, packet);
        return true;
    }

    bool transient(uint32_t nowMs) const {
        return nowMs < transientEndMs;
    }

private:
    float real[window] = {};
    float imag[window] = {};
    float rawSamples[window] = {};
    ArduinoFFT<float> fft{real, imag, window, sampleRateHz};
    uint32_t transientEndMs = 0;

    void analyze(const Config& config) {
        fft.windowing(FFT_WIN_TYP_HAMMING, FFT_FORWARD);
        fft.compute(FFT_FORWARD);
        fft.complexToMagnitude();
        constexpr float binHz = static_cast<float>(sampleRateHz) / window;
        const int bassLimit = static_cast<int>(config.bassFreqMax / binHz);
        const int trebleLimit = static_cast<int>(config.trebleFreqMin / binHz);
        float sum[3] = {};
        int count[3] = {};
        float peak = 0;
        currentFreq = 0;
        for (int i = 1; i < static_cast<int>(window / 2); ++i) {
            const int band = i <= bassLimit ? 0 : (i >= trebleLimit ? 2 : 1);
            sum[band] += real[i];
            ++count[band];
            if (real[i] > peak) {
                peak = real[i];
                currentFreq = i * binHz;
            }
        }
        bassEnergy = count[0] ? sum[0] / count[0] : 0;
        midEnergy = count[1] ? sum[1] / count[1] : 0;
        trebleEnergy = count[2] ? sum[2] / count[2] : 0;
    }

    int selectedBand(const Config& config) const {
        if (levelLP <= 0 || levelLP < config.motorLevelGate) {
            return -1;
        }
        if (config.useBandSplitter) {
            if (bassEnergy > midEnergy && bassEnergy > trebleEnergy) {
                return 0;
            }
            return midEnergy > trebleEnergy ? 1 : 2;
        }
        if (currentFreq < config.bassFreqMax) {
            return 0;
        }
        return currentFreq > config.trebleFreqMin ? 2 : 1;
    }

    void pack(const Config& config, uint32_t nowMs, HapticMessage& packet) const {
        // The original motor and level envelopes used identical input and smoothing.
        const int band = selectedBand(config);
        const uint8_t mid = band == 1 ? config.midMode : 0;
        const uint8_t treble = band == 2 ? config.trebleMode : 0;
        const bool boost = transient(nowMs);
        int duty = 0;
        if (levelLP > config.motorLevelGate) {
            const float x = constrain(levelLP, config.motorLevelGate, config.motorLevelHigh);
            const float t = (x - config.motorLevelGate) / (config.motorLevelHigh - config.motorLevelGate);
            duty = constrain(int(config.motorDutyStart + t * (config.motorDutyMax - config.motorDutyStart)),
                             0, config.motorDutyMax);
        }
        if (boost) {
            duty = constrain(duty + 50, 0, config.motorDutyMax);
        }
        memcpy(packet.filter, HAPTIC_FILTER_STR, HAPTIC_FILTER_LEN);
        // Channel zero always carries the full envelope, including non-bass audio.
        packet.channels[0] = {1, uint8_t(duty), config.bassPattern};
        packet.channels[1] = {uint8_t(config.forceForward ? 1 : mid), uint8_t(mid ? duty : 0), config.midPattern};
        packet.channels[2] = {uint8_t(config.forceForward ? 1 : treble), uint8_t(treble ? duty : 0), config.treblePattern};
        packet.channels[3] = {uint8_t(config.forceForward ? 1 : config.transientMode),
                              uint8_t(boost ? config.motorDutyMax : 0), config.transientPattern};
    }
};
