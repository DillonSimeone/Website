#pragma once
#include <AudioProcessing.h>

class Envelope {
    float level = 0;

public:
    float update(float sample) {
        level = audioProcessing::smooth(level, sample, 0.5f, 0.25f);
        return level;
    }
};
