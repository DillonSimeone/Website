#pragma once
#include <Arduino.h>
#include <Wire.h>
#include <Adafruit_Sensor.h>
#include <Adafruit_BNO055.h>
#include <utility/imumaths.h>
#include <BLEMIDI_Transport.h>
#include <hardware/BLEMIDI_ESP32.h>

BLEMIDI_CREATE_INSTANCE("GeLu2PrototypeMIDI", MIDI);
Adafruit_BNO055 bno = Adafruit_BNO055(55, 0x28, &Wire);
int lastMidiYaw = -1;
int lastMidiRoll = -1;

inline bool beginMotion() {
    if (!bno.begin()) {
        Serial.println("BNO055 missing");
        return false;
    }
    delay(1000);
    MIDI.begin();
    return true;
}

struct Motion {
    float pitch;
    float yaw;
};

inline Motion updateMotion() {
    sensors_event_t orientationData;
    bno.getEvent(&orientationData, Adafruit_BNO055::VECTOR_EULER);

    const float pitch = orientationData.orientation.x;
    const float yaw = orientationData.orientation.y;
    const float roll = orientationData.orientation.z;  // Halve the roll to make the arm movement more sensitive

    int midiRoll = map(roll, 0, 360, 0, 127);

    int midiPitch = map(pitch, 0, 360, 0, 127);
    MIDI.sendControlChange(60, abs(midiPitch), 1);

    int midiYaw = map(yaw, 0, 360, 0, 127);

    // MIDI Note Off/On Logic for Yaw
    if (midiYaw != lastMidiYaw) {
        if (lastMidiYaw != -1) {
            MIDI.sendNoteOff(abs(lastMidiYaw), 0, 2); // Note Off for the last Yaw value
        }
        MIDI.sendNoteOn(abs(midiYaw), 100, 2); // Note On for new Yaw value
        lastMidiYaw = midiYaw; // Update lastMidiYaw
    }

    // MIDI Note Off/On Logic for Roll
    if (midiRoll != lastMidiRoll) {
        if (lastMidiRoll != -1) {
            MIDI.sendNoteOff(abs(lastMidiRoll), 0, 1); // Note Off for the last Roll value
        }
        MIDI.sendNoteOn(abs(midiRoll), 100, 1); // Note On for new Roll value
        lastMidiRoll = midiRoll; // Update lastMidiRoll
    }
    return {pitch, yaw};
}
