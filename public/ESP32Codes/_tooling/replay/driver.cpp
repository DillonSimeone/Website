#include <stdint.h>
#include <stdio.h>
#include <string.h>
#include "LeaderEngine.h"
#include "AdpcmEncoder.h"

template<typename Packet>
void emit(char kind, size_t sample, const Packet& packet) {
    const auto* bytes = reinterpret_cast<const uint8_t*>(&packet);
    printf("%c %zu ", kind, sample);
    for (size_t i = 0; i < sizeof(packet); ++i) {
        printf("%02x", static_cast<unsigned>(bytes[i]));
    }
    putchar('\n');
}

int main(int argc, char** argv) {
    if (argc != 3) {
        return 1;
    }
    FILE* fp = fopen(argv[1], "rb");
    if (!fp) {
        return 2;
    }
    const bool split = strcmp(argv[2], "split") == 0;
    Config settings;
    if (split) {
        settings.forceForward = false;
        settings.useBandSplitter = true;
        settings.transientThreshold = 1.4f;
        settings.micGain = 0.12f;
    }
    LeaderEngine engine;
    AdpcmEncoder encoder;
    HapticMessage message = {};
    int32_t slots[64] = {};
    size_t n = 0;
    size_t total = 0;
    int16_t pcm;
    while (fread(&pcm, sizeof(pcm), 1, fp) == 1) {
        // Expand PCM16 to a signed left-aligned MEMS slot without shifting negatives.
        slots[n++] = static_cast<int32_t>(pcm) * 65536;
        ++total;
        if (n == 64) {
            if (!engine.process(slots, n, total / 16, settings, message)) {
                return 3;
            }
            emit('H', total, message);
            n = 0;
        }
        // Drop one packet in split mode to exercise disconnect and codec reset.
        if (encoder.push(pcm, !split || total != 4800)) {
            emit('B', total, encoder.pkt);
        }
    }
    if (ferror(fp)) {
        return 4;
    }
    fclose(fp);
    if (n && engine.process(slots, n, total / 16, settings, message)) {
        emit('H', total, message);
    }
}
