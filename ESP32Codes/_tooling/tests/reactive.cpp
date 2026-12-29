#include <cassert>
#include "../../PlatformIO/03_Visuals_Art/CymaSpace/shared/Peak.h"
#include "../../PlatformIO/03_Visuals_Art/shared/BraceLevel.h"

int main() {
    using namespace starAudio;
    double bins[sampleCount] = {};
    assert(findPeak(bins).frequencyHz == 0);
    bins[2] = bins[7] = 6000;
    bins[sampleCount / 2] = 1000000;
    Peak peak = findPeak(bins);
    assert(peak.frequencyHz == 38);
    assert(classicColor(peak).brightness == 255);
    assert(classicColor({0, 5999}).brightness == 0);
    assert(washColor({2500, 3900}).brightness == 99);
    assert(washColor({2500, 4000}).brightness == 102);
    assert(washColor({2500, 12000}).brightness == 255);
    Color trail = trailColor({1100, 5000000});
    assert(trail.hue == 255 && trail.brightness == 255);
    assert(!spawnTrail(peak, trail));
    assert(!spawnTrail({50, 0}, {0, 30}));
    assert(spawnTrail({50, 0}, {0, 31}));
    assert(brace::intensity(-5, 5) == 0);
    assert(brace::intensity(50, 50) == 0);
    assert(brace::intensity(-525, 50) == 127);
    assert(brace::intensity(1000, 50) == 255);
    assert(brace::intensity(-32768, 5) == 255);
}
