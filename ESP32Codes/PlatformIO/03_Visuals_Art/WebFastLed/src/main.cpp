#include "../../../00_SharedCode/StartupHealth/src/FieldTrace.h"
#include "Storage.h"
#include "Strip.h"
#include "Portal.h"
#include <LittleFS.h>

void setup() {
    C3_TRACE(Serial.begin(115200));
    delay(500);

    if (!LittleFS.begin(true)) {
        C3_TRACE(Serial.println("LittleFS Mount Failed"));
    }

    // Create patterns directory if needed
    if (!LittleFS.exists("/patterns")) {
        LittleFS.mkdir("/patterns");
    }

    loadSettings();

    initFastLED();

    // Load first pattern or default
    setPatternCode("h = i/n + t*0.2;\nhsv(h, 1, 1)");
    startPortal();
}

void loop() {
    servicePortal();
    yield(); // Give async tasks time
    updateLeds();
    yield(); // Give async tasks time
    delay(1); // Minimal delay to yield to scheduler
}
