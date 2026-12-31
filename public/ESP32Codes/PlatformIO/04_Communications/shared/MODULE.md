# PWM portal

Share one browser page, STA/AP fallback and request parser across ESP32WebsiteControlledPWM and its legacy Arduino sketch. The normal target uses LEDC and the legacy variant uses analogWrite.

PwmPortal.h expects writeChannel, local credentials, Arduino networking headers and StationStartup.h. Keep data private. The page remains in flash and HTML is assembled per request. Reject channels outside 0 through 3, duty outside 0 through 255 and malformed decimal fields with HTTP 400. If station startup times out, try AP and captive DNS.

Run node _tooling/test-modules.js portal-session and rebuild esp32c3. Use node _tooling/export-pwm.js to create a standalone Arduino sketch in the ignored PlatformIO build directory. Treat the export as private. Check actual wiring before enabling outputs.
