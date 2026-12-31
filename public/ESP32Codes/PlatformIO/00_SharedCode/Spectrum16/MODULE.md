# Spectrum16

Analyze a 16 kHz, left-channel 16-bit microphone and drive NeoPixel hue and brightness. ESP32I2SMic logs the mean magnitude and CogworksMiniESP32C3 uses it for threshold outputs.

Include SpectrumPixels.h from one entry point after defining I2S_PORT, MIC_SEL, I2S_SD, I2S_WS, I2S_SCK, LED_PIN, LED_COUNT and LED_BRIGHTNESS. Declare arduinoFFT and the chosen LED library in platformio.ini. Call setupI2SMic and ledSetup, then analyzeFreq(traceMagnitude) and ledFreqAmp in the loop. The optional USE_FASTLED branch needs its own build check.

The two FFT planes use 8192 static bytes. The input block needs 2048 stack bytes plus driver DMA. Startup failure disables reads. Short or failed reads zero magnitude so a previous sample cannot keep a motor active. A blocking DMA read still requires working input clocks. This diagnostic contract differs from I2sAudioInput's 32-bit slots.

Rebuild both esp32c3 targets and check known tones, silence, startup and thresholds on wired hardware. See ../../Modularization.md for sizes.
