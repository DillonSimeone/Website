#include <StarAudio.h>
starAudio::Analyzer analyzer;

#include <FastLED.h>
constexpr int count = 150;
CRGB leds[count];

void setup() {
    Serial.begin(115200);
    analyzer.begin(4);
    FastLED.addLeds<WS2812B, 6, GRB>(leds, count);
    FastLED.setBrightness(255);
}

void loop() {
    // Each pixel represents a separate 512-sample interval in this prototype.
    for (auto& pixel : leds) {
        starAudio::Peak peak;
        if (!analyzer.read(peak)) {
            return;
        }
        const auto color = classicColor(peak);
        printPeak(peak, 6000);
        printColor(color);
        pixel = CHSV(color.hue, 255, color.brightness);
    }
    FastLED.show();
    delay(10);
}
