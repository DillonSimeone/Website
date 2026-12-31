#include <InputBlock.h>
#include <I2sAudioInput.h>
#include <Arduino.h>
//Code taken from https://github.com/atomic14/esp32-i2s-mic-test/blob/main/i2s_mic_test/i2s_mic_test.ino

#include <driver/i2s.h>
#include <Arduino.h>

#define SAMPLE_BUFFER_SIZE 512
#define SAMPLE_RATE 8000
// most microphones will probably default to left channel but you may need to tie the L/R pin low
#define I2S_MIC_CHANNEL I2S_CHANNEL_FMT_ONLY_LEFT



#if defined(CONFIG_IDF_TARGET_ESP32C3)
#define I2S_MIC_SERIAL_CLOCK GPIO_NUM_4 //sck
#define I2S_MIC_LEFT_RIGHT_CLOCK GPIO_NUM_5 //ws
#define I2S_MIC_SERIAL_DATA GPIO_NUM_6 //sd
#else
#define I2S_MIC_SERIAL_CLOCK GPIO_NUM_14 //sck
#define I2S_MIC_LEFT_RIGHT_CLOCK GPIO_NUM_15 //ws
#define I2S_MIC_SERIAL_DATA GPIO_NUM_30 //sd
#endif

// don't mess around with this
static bool micReady = false;
int32_t raw_samples[SAMPLE_BUFFER_SIZE];

void setup() {
  // Set pin 2 as an output
  pinMode(2, OUTPUT);
  pinMode(13, OUTPUT);
  // we need serial output for the plotter
  Serial.begin(115200);
  // start up the I2S peripheral
    micReady = i2sAudioInput::begin({I2S_NUM_0, I2S_MIC_SERIAL_CLOCK, I2S_MIC_LEFT_RIGHT_CLOCK, I2S_MIC_SERIAL_DATA,
        SAMPLE_RATE, 4, 1024, I2S_CHANNEL_FMT_ONLY_LEFT}) == ESP_OK;
    if (!micReady) {
        Serial.println("I2S startup failed");
    }
}


void loop() {
    if (!micReady) {
        delay(100);
        return;
    }
    const int samples_read = i2sAudioInput::readBlock(I2S_NUM_0, raw_samples, portMAX_DELAY);
  // dump the samples out to the serial channel.
  for (int i = 0; i < samples_read; i++)
  {
    if(raw_samples[i] > 350000000){
      digitalWrite(2, HIGH);
      digitalWrite(13, HIGH);
      delay(40); 

      digitalWrite(2, LOW);
      digitalWrite(13, LOW);
      delay(12);

      Serial.printf("%ld\n", raw_samples[i]);
    }
    
  }
  delay(100);
}
