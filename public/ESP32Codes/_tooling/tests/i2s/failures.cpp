#include "../../../PlatformIO/00_SharedCode/I2sAudioInput/src/I2sAudioInput.h"

int main() {
    const i2sAudioInput::Config input{1, 6, 7, 2, 16000, 4, 256, 0};
    installError = 101;
    assert(i2sAudioInput::begin(input) == 101);
    assert(!installed && pinCalls == 0 && releases == 0);
    installError = ESP_OK;
    pinError = 102;
    assert(i2sAudioInput::begin(input) == 102);
    assert(!installed && pinCalls == 1 && releases == 1);
    pinError = ESP_OK;
    assert(i2sAudioInput::begin(input) == ESP_OK);
    assert(installed && pinCalls == 2 && releases == 1);
}
