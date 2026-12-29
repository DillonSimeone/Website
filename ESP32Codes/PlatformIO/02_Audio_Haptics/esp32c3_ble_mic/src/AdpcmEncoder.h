#pragma once

#include <stdint.h>
#include <stddef.h>

static constexpr size_t   SAMPLES_PER_PKT  = 480;   // 30 ms of audio per packet (33.33 pkts/s)
static constexpr size_t   ADPCM_DATA_BYTES = SAMPLES_PER_PKT / 2; // 240 bytes

struct __attribute__((packed)) AdpcmPacket {
    uint16_t seq;
    int16_t  pred;
    uint8_t  index;
    uint8_t  reserved;
    uint8_t  data[ADPCM_DATA_BYTES];
};

static_assert(sizeof(AdpcmPacket) == 246, "Unexpected ADPCM packet layout");

static const int8_t kImaIndexTable[16] = {
    -1, -1, -1, -1, 2, 4, 6, 8,
    -1, -1, -1, -1, 2, 4, 6, 8
};

static const int16_t kImaStepTable[89] = {
    7, 8, 9, 10, 11, 12, 13, 14, 16, 17,
    19, 21, 23, 25, 28, 31, 34, 37, 41, 45,
    50, 55, 60, 66, 73, 80, 88, 97, 107, 118,
    130, 143, 157, 173, 190, 209, 230, 253, 279, 307,
    337, 371, 408, 449, 494, 544, 598, 658, 724, 796,
    876, 963, 1060, 1166, 1282, 1411, 1552, 1707, 1878, 2066,
    2272, 2499, 2749, 3024, 3327, 3660, 4026, 4428, 4871, 5358,
    5894, 6484, 7132, 7845, 8630, 9493, 10442, 11487, 12635, 13899,
    15289, 16818, 18500, 20350, 22385, 24623, 27086, 29794, 32767
};

static inline uint8_t imaEncodeSample(int16_t sample, int32_t& pred, int32_t& index) {
    int32_t step = kImaStepTable[index];
    int32_t diff = static_cast<int32_t>(sample) - pred;
    uint8_t nibble = 0;

    if (diff < 0) {
        nibble = 8;
        diff = -diff;
    }

    int32_t delta = step >> 3;
    if (diff >= step) {
        nibble |= 4;
        diff -= step;
        delta += step;
    }
    if (diff >= (step >> 1)) {
        nibble |= 2;
        diff -= (step >> 1);
        delta += (step >> 1);
    }
    if (diff >= (step >> 2)) {
        nibble |= 1;
        delta += (step >> 2);
    }

    if (nibble & 8) {
        pred -= delta;
    } else {
        pred += delta;
    }
    if (pred > 32767) {
        pred = 32767;
    }
    if (pred < -32768) {
        pred = -32768;
    }

    index += kImaIndexTable[nibble];
    if (index < 0) {
        index = 0;
    }
    if (index > 88) {
        index = 88;
    }

    return nibble & 0x0F;
}


class AdpcmEncoder {
    int32_t predictor = 0;
    int32_t index = 0;
    size_t samples = 0;
    uint16_t sequence = 0;

public:
    AdpcmPacket pkt = {};

    bool push(int16_t sample, bool streaming) {
        if (samples == 0) {
            pkt.pred = static_cast<int16_t>(predictor);
            pkt.index = static_cast<uint8_t>(index);
            pkt.reserved = 0;
        }
        const uint8_t nibble = imaEncodeSample(sample, predictor, index);
        if ((samples & 1) == 0) {
            pkt.data[samples / 2] = nibble;
        } else {
            pkt.data[samples / 2] |= static_cast<uint8_t>(nibble << 4);
        }
        ++samples;
        if (samples < SAMPLES_PER_PKT) {
            return false;
        }
        samples = 0;
        if (!streaming) {
            sequence = 0;
            predictor = 0;
            index = 0;
            return false;
        }
        pkt.seq = sequence++;
        return true;
    }
};
