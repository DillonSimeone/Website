# WifiPortalLite

Connect an ESP32 station during startup and service reconnects from the app loop. The module also labels reset reasons and refreshes mDNS and OTA on reconnect.

## Contract

Ember uses the shared_wifi namespace. Supply StaConfig with live credential strings, hostname, attempt timeout in milliseconds and attempt count. Keep settings persistence, fallback AP policy and portal controls in the application.

connect() blocks during startup and returns false on failure. The defaults allow three 7000 ms attempts plus scan and setup time. Never call it from a render or audio callback. Pass current millis(), credentials, hostname, enabled and AP mode to service() from the app loop. Retries are spaced 15 seconds apart.

## Verification

Build Ember esp32c3 before and after edits and compare resource use. Isolated RAM and flash costs have not been measured. Check initial connection, missing network, AP mode and recovery on hardware before promotion. Keep credentials out of logs and fixtures.
