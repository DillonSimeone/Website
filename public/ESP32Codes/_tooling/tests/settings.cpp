#include "../../PlatformIO/02_Audio_Haptics/WirelessHaptic/ESP32_AudioHaptic_Leader/src/SettingsFields.h"
#include <assert.h>
#include <string.h>

int main() {
    Config config;
    assert(floatFields[0].parse(config, "0.1"));
    assert(!floatFields[0].parse(config, "0.01"));
    assert(!floatFields[0].parse(config, "nan"));
    assert(!floatFields[0].parse(config, "1x"));
    assert(config.micGain == 0.1f);
    assert(floatFields[0].bounded(NAN) == Config{}.micGain);
    assert(intFields[0].bounded(300) == 255);
    assert(!intFields[0].parse(config, "100.5"));
    assert(!byteFields[0].parse(config, "257"));
    assert(boolFields[0].parse(config, "1"));
    assert(config.useBandSplitter);
    assert(!boolFields[0].parse(config, "2"));
    assert(strcmp(floatFields[4].storageKey, "tth") == 0);
    assert(strcmp(intFields[1].storageKey, "pdm") == 0);
}
