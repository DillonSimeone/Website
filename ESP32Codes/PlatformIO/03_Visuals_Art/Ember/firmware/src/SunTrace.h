#pragma once

// Observe the exact GRB bytes before the driver sees them. Render task only.
struct SunTrace {
    unsigned peakGreen = 0;
    unsigned mismatchedFrames = 0;
    unsigned writeErrors = 0;
    unsigned frames = 0;

    void inspect(const uint8_t* grb, int count) {
        bool mismatch = false;
        for (int i = 0; i < count; ++i) {
            const uint8_t* pixel = grb + 3 * i;
            if (pixel[0] > peakGreen) {
                peakGreen = pixel[0];
            }
            if (i >= 64 && memcmp(pixel, grb + 3 * (i % 64), 3) != 0) {
                mismatch = true;
            }
        }
        mismatchedFrames += mismatch;
        ++frames;
    }
};
