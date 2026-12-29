#include <StarAudio.h>
starAudio::Analyzer analyzer;

#include <FastLED.h>
constexpr int count = 300;
CRGB leds[count];

void setup() {
    Serial.begin(57600);
    Serial.println("resetting");
    analyzer.begin(4);
    FastLED.addLeds<WS2812, 6, GRB>(leds, count);
    FastLED.setBrightness(50);
}

void loop() {
    starAudio::Peak peak;
    if (!analyzer.read(peak)) {
        return;
    }
    const auto color = washColor(peak);
    printPeak(peak, 10000);
    printColor(color, "FFTHue: ");
    if (color.brightness > 100) {
        Serial.print("Shrek");
        fill_solid(leds, count, CHSV(color.hue, 255, 255));
        FastLED.show();
    } else {
        Serial.print("Not Shrek");
        fadeToBlackBy(leds, count, 20);
        FastLED.show();
        delay(1);
    }
}
