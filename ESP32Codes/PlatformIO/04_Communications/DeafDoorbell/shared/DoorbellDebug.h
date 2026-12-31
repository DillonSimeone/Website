#pragma once
#include <Arduino.h>

#if defined(DEBUG_ENABLED) && !defined(APOTHEOSIS_FIELD)
  #define DEBUG_PRINT(x)       do { if (Serial.availableForWrite() >= 32) Serial.print(x); } while(0)
  #define DEBUG_PRINTF(...)    do { if (Serial.availableForWrite() >= 64) Serial.printf(__VA_ARGS__); } while(0)
  #define DEBUG_PRINTLN(x)     do { if (Serial.availableForWrite() >= 32) Serial.println(x); } while(0)
#else
  #define DEBUG_PRINT(x)
  #define DEBUG_PRINTF(...)
  #define DEBUG_PRINTLN(x)
#endif
