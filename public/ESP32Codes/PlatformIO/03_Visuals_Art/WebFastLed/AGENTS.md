# WebFastLed: Live-Programmable LED Control

## Overview
An advanced, browser-based LED pattern development environment. It allows users to write mathematical expressions in a dedicated web UI that are then parsed and executed in real-time on the ESP32 to drive NeoPixels.

## Hardware Setup
*   **Microcontroller:** ESP32
*   **LED Strip:** WS2812B (GPIO 2 fixed by the FastLED template, the saved pin field is metadata only).
*   **Filesystem:** Uses LittleFS to store settings and saved patterns.

## Key Features
*   **Expression Engine:** A custom-built lexer and parser (VM) that evaluates math expressions for every pixel with a 33 ms target frame interval.
*   **Web IDE:** A sleek web interface with a code editor, color picker, and real-time "Live" preview.
*   **Standard Functions:** Support for `sin()`, `cos()`, `hsv()`, `rgb()`, `triangle()`, the variables like `index`, `time`, and `n` (pixel count).
*   **mDNS & API:** Accessible via `http://WFL.local`. Includes a JSON API for settings management and pattern CRUD operations.
*   **WiFi Fallback:** Uses saved station settings or starts the WFL access point. Never embed private station credentials.

## Editing and testing
Portal.cpp handles network, WebSocket and HTTP. Storage.cpp owns LittleFS and synchronizes pattern text. Strip.cpp uses one snapshot per frame and retains the allocated count until reboot. Lexer.h and PatternVM.h implement the language. Keep VM functions aligned with the editor. The parser still interprets each pixel and uses dynamic strings. Test long expressions on device.
Build esp32c3 and buildfs. Check data/index.html, saved patterns, editing during output, brightness 0 to 255 and counts 1 to 1000. Reboot to apply a new count.
