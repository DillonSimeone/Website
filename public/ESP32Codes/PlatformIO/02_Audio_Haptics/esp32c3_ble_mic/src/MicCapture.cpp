#include "../../../00_SharedCode/StartupHealth/src/FieldTrace.h"
#include <Arduino.h>
#include <driver/adc.h>
#include "MicCapture.h"
#include "BleStream.h"

// --- Hardware Pinout ---
static constexpr int PIN_MIC_SOFT_GND = 4;              // MAX4466 GND -> GPIO 4 (driven LOW)
static constexpr uint8_t MIC_ADC_CH   = ADC1_CHANNEL_3; // GPIO 3 -> ADC1_CHANNEL_3

// --- Audio & IMA-ADPCM Packet Config ---
static constexpr uint32_t SAMPLE_RATE_HZ   = 16000;
static constexpr uint32_t ADC_OVERSAMPLE   = 2;     // 32 kHz DMA -> average 2 -> 16 kHz
static constexpr float    MIC_DIGITAL_GAIN = 32.0f;

// --- Continuous DMA ADC + DSP + IMA-ADPCM Task ---
static volatile int32_t s_diagRawMin = 4095;
static volatile int32_t s_diagRawMax = 0;
static volatile float   s_diagDcEst  = 2048.0f;

static void adcDmaTask(void* arg) {
    static constexpr size_t DMA_CHUNK_SAMPLES = 120 * ADC_OVERSAMPLE;
    static constexpr size_t DMA_READ_BYTES    = DMA_CHUNK_SAMPLES * sizeof(adc_digi_output_data_t);
    uint8_t dmaBuf[DMA_READ_BYTES];

    // Float DC tracker & 80 Hz single-pole HPF (zero fixed-point DC bias)
    float dcEst = 2048.0f;
    float prevX = 0.0f;
    float hpY   = 0.0f;
    // alpha = 1 / (1 + 2*pi*80/16000) = 0.96954
    static constexpr float HPF_ALPHA = 0.96954f;
    static constexpr float DC_ALPHA  = 0.001f;

    AdpcmEncoder encoder;
    uint32_t osAcc = 0;
    uint32_t osCnt = 0;

    while (true) {
        uint32_t outLen = 0;
        esp_err_t ret = adc_digi_read_bytes(dmaBuf, DMA_READ_BYTES, &outLen, portMAX_DELAY);
        if (ret != ESP_OK && ret != ESP_ERR_INVALID_STATE) {
            vTaskDelay(1);
            continue;
        }

        size_t count = outLen / sizeof(adc_digi_output_data_t);
        auto* items = reinterpret_cast<adc_digi_output_data_t*>(dmaBuf);

        for (size_t i = 0; i < count; ++i) {
            if (items[i].type2.unit != 0 || items[i].type2.channel != MIC_ADC_CH) {
                continue;
            }
            int32_t rawSample = static_cast<int32_t>(items[i].type2.data);
            if (rawSample < s_diagRawMin) {
                s_diagRawMin = rawSample;
            }
            if (rawSample > s_diagRawMax) {
                s_diagRawMax = rawSample;
            }

            osAcc += static_cast<uint32_t>(rawSample);
            osCnt++;
            if (osCnt < ADC_OVERSAMPLE) {
                continue;
            }
            float raw = static_cast<float>(osAcc) / static_cast<float>(ADC_OVERSAMPLE);
            osAcc = 0;
            osCnt = 0;

            // Slow DC bias tracking
            dcEst += DC_ALPHA * (raw - dcEst);
            s_diagDcEst = dcEst;
            float x = raw - dcEst;

            // Single-pole 80 Hz high-pass filter
            hpY = HPF_ALPHA * (hpY + x - prevX);
            prevX = x;

            // Scale to 16-bit PCM with saturation
            int32_t pcm32 = static_cast<int32_t>(hpY * MIC_DIGITAL_GAIN);
            if (pcm32 > 32767) {
                pcm32 = 32767;
            }
            if (pcm32 < -32768) {
                pcm32 = -32768;
            }
            int16_t pcm16 = static_cast<int16_t>(pcm32);

            if (encoder.push(pcm16, streaming())) {
                enqueuePacket(encoder.pkt);
            }
        }
    }
}

static bool initAdcDma() {
    adc_digi_init_config_t initCfg = {
        .max_store_buf_size = 120 * ADC_OVERSAMPLE * sizeof(adc_digi_output_data_t) * 4,
        .conv_num_each_intr = 120 * ADC_OVERSAMPLE * sizeof(adc_digi_output_data_t),
        .adc1_chan_mask     = BIT(MIC_ADC_CH),
        .adc2_chan_mask     = 0,
    };
    esp_err_t e1 = adc_digi_initialize(&initCfg);
    if (e1 != ESP_OK) {
        C3_TRACE(Serial.printf("adc_digi_initialize failed: %d\n", e1));
        return false;
    }

    static adc_digi_pattern_config_t pattern = {
        .atten     = ADC_ATTEN_DB_11,
        .channel   = MIC_ADC_CH,
        .unit      = 0,
        .bit_width = SOC_ADC_DIGI_MAX_BITWIDTH,
    };

    adc_digi_configuration_t digiCfg = {
        .conv_limit_en  = false,
        .conv_limit_num = 250,
        .pattern_num    = 1,
        .adc_pattern    = &pattern,
        .sample_freq_hz = SAMPLE_RATE_HZ * ADC_OVERSAMPLE,
        .conv_mode      = ADC_CONV_SINGLE_UNIT_1,
        .format         = ADC_DIGI_OUTPUT_FORMAT_TYPE2,
    };
    esp_err_t e2 = adc_digi_controller_configure(&digiCfg);
    if (e2 != ESP_OK) {
        C3_TRACE(Serial.printf("adc_digi_controller_configure failed: %d\n", e2));
        return false;
    }
    esp_err_t e3 = adc_digi_start();
    if (e3 != ESP_OK) {
        C3_TRACE(Serial.printf("adc_digi_start failed: %d\n", e3));
        return false;
    }
    C3_TRACE(Serial.println("ADC DMA started OK"));
    return true;
}

void prepareMicGround() {
    // CRITICAL: Configure GPIO 4 as Soft Ground (OUTPUT LOW) BEFORE ADC or radio init
    pinMode(PIN_MIC_SOFT_GND, OUTPUT);
    digitalWrite(PIN_MIC_SOFT_GND, LOW);
}

bool beginCapture() {
    // Switch GPIO 3 to Analog / ADC1_CHANNEL_3 before starting DMA
    pinMode(3, ANALOG);
    adc1_config_width(ADC_WIDTH_BIT_12);
    adc1_config_channel_atten(ADC1_CHANNEL_3, ADC_ATTEN_DB_11);
    C3_TRACE(Serial.printf("Pre-DMA analogRead(3) = %d\n", analogRead(3)));

    return initAdcDma();
}

bool startCaptureTask() {
    return xTaskCreate(adcDmaTask, "adc_dma", 4096, nullptr, 3, nullptr) == pdPASS;
}
