#pragma once
struct Updates {
    int starts = 0;
    void end() {}
    void begin() { ++starts; }
};
inline Updates ArduinoOTA;
