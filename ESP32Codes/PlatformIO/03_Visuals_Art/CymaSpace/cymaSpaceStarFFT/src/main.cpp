#include <StarAudio.h>
starAudio::Analyzer analyzer;

#include <Adafruit_NeoPixel.h>
Adafruit_NeoPixel strip(70, 6, NEO_GRB + NEO_KHZ800);

void setup() {
    strip.begin();
    strip.show();
    Serial.begin(115200);
    analyzer.begin(4);
}

void loop() {
    const unsigned long startMs = millis();
    starAudio::Peak peak;
    if (!analyzer.read(peak)) {
        return;
    }
    auto color = classicColor(peak);
    color.brightness = max(10, color.brightness);
    printColor(color);
    for (int i = 0; i < strip.numPixels(); ++i) {
        strip.setPixelColor(i, strip.ColorHSV(color.hue * 256, 255, color.brightness));
    }
    // This original timing probe intentionally skips strip.show() after setup.
    Serial.print("Loop Duration: ");
    Serial.print(millis() - startMs);
    Serial.println(" ms");
    Serial.print("Free Heap: ");
    Serial.println(ESP.getFreeHeap());
}
