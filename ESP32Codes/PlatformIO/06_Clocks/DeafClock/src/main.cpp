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
#define I2S_MIC_SERIAL_CLOCK GPIO_NUM_4
#define I2S_MIC_LEFT_RIGHT_CLOCK GPIO_NUM_5
#define I2S_MIC_SERIAL_DATA GPIO_NUM_6
#define led1 0
#define led2 1
#define led3 2
#define led4 3
#define led5 7
#define led6 8
#define led7 9
#define led8 10
#define led9_to_12 20
#define DEAF_C3_PINS
#else
#define I2S_MIC_SERIAL_CLOCK GPIO_NUM_14 //sck
#endif
#ifndef DEAF_C3_PINS
#define I2S_MIC_LEFT_RIGHT_CLOCK GPIO_NUM_15 //ws
#define I2S_MIC_SERIAL_DATA GPIO_NUM_32 //sd

#define led1 11
#define led2 12
#define led3 13
#define led4 43
#define led5 44
#define led6 18
#define led7 17
#define led8 21
#define led9_to_12 16
#endif
const int ledPins[] = {led1, led2, led3, led4, led5, led6, led7, led8, led9_to_12};

// don't mess around with this
static bool micReady = false;
int32_t raw_samples[SAMPLE_BUFFER_SIZE];

void setup() {
  // Set pin 2 as an output
  pinMode(1, OUTPUT);
  // we need serial output for the plotter
  Serial.begin(115200);
  // start up the I2S peripheral
    micReady = i2sAudioInput::begin({I2S_NUM_0, I2S_MIC_SERIAL_CLOCK, I2S_MIC_LEFT_RIGHT_CLOCK, I2S_MIC_SERIAL_DATA,
        SAMPLE_RATE, 4, 1024, I2S_CHANNEL_FMT_ONLY_LEFT}) == ESP_OK;
    if (!micReady) {
        Serial.println("I2S startup failed");
    }

  for (int i = 0; i < sizeof(ledPins) / sizeof(ledPins[0]); i++) {
    pinMode(ledPins[i], OUTPUT);  // Set each pin in the array to output mode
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
      int randomIndex = random(0, sizeof(ledPins) / sizeof(ledPins[0]));

      digitalWrite(1, HIGH);
      digitalWrite(ledPins[randomIndex], HIGH);
      delay(40); 

      digitalWrite(1, LOW);
      digitalWrite(ledPins[randomIndex], LOW);
      delay(12);

      Serial.printf("%ld\n", raw_samples[i]);
    }
    
  }
  delay(100);
}
