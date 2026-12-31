#include "../../../PlatformIO/00_SharedCode/I2sAudioInput/src/I2sAudioInput.h"

#include <cstddef>
static int readError = 0;
static size_t count = 0;
int i2s_read(int port, void*, size_t limit, size_t* bytes, uint32_t timeout) {
    assert(port == 1 && limit == 16 && timeout == 25);
    *bytes = count;
    return readError;
}
#include "../../../PlatformIO/00_SharedCode/I2sAudioInput/src/InputBlock.h"

int main() {
    int32_t samples[4] = {};
    count = 8;
    assert(i2sAudioInput::readBlock(1, samples, 25) == 2);
    count = 7;
    assert(!i2sAudioInput::readBlock(1, samples, 25));
    count = 20;
    assert(!i2sAudioInput::readBlock(1, samples, 25));
    count = 16;
    readError = 1;
    assert(!i2sAudioInput::readBlock(1, samples, 25));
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
