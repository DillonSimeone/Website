#pragma once
// One ADC1 channel, continuously clocked even while RMT sends a long frame.
// C3 ADC1 channels 0..4 coincide with their GPIO numbers.
static adc_digi_output_data_t samples[FFT_N];
static bool dmaRunning;
static bool analogFirstSample = true;
static uint32_t analogPartialBytes = 0;

static bool beginAnalog(int channel) {
    analogFirstSample = true;
    analogPartialBytes = 0;
    adc_digi_init_config_t init = {};
    init.max_store_buf_size = sizeof(samples)*6;
    init.conv_num_each_intr = sizeof(samples);
    init.adc1_chan_mask = 1u << channel;
    if (adc_digi_initialize(&init) != ESP_OK) return false;
    adc_digi_pattern_config_t pattern = {};
    pattern.atten = ADC_ATTEN_DB_11;
    pattern.channel = channel;
    pattern.unit = 0;
    pattern.bit_width = 12;
    adc_digi_configuration_t cfg = {};
    cfg.pattern_num = 1;
    cfg.adc_pattern = &pattern;
    cfg.sample_freq_hz = SAMPLE_RATE;
    cfg.conv_mode = ADC_CONV_SINGLE_UNIT_1;
    cfg.format = ADC_DIGI_OUTPUT_FORMAT_TYPE2;
    cfg.conv_limit_num = 250;
    if (adc_digi_controller_configure(&cfg) == ESP_OK && adc_digi_start() == ESP_OK)
        return true;
    adc_digi_deinitialize();
    return false;
}

static bool readAnalog(float* out, float& prev, float& hp, float& mad, int& last) {
    while (analogPartialBytes < sizeof(samples)) {
        uint32_t got = 0;
        auto status = adc_digi_read_bytes(reinterpret_cast<uint8_t*>(samples)+analogPartialBytes,
                                          sizeof(samples)-analogPartialBytes, &got, 40);
        if (!got || (status != ESP_OK && status != ESP_ERR_INVALID_STATE)) return false;
        analogPartialBytes += got;
    }
    analogPartialBytes = 0;
    if (analogFirstSample) { prev = samples[0].type2.data; analogFirstSample = false; }
    float total = 0;
    for (int i=0; i<FFT_N; ++i) {
        last = samples[i].type2.data;
        hp = last - prev + .97f * hp;
        prev = last;
        total += fabsf(hp);
        out[i] = hp / 2048.f;
    }
    mad = total / FFT_N * ANALOG_MAD_SCALE * settings.micGain;
    return true;
}
