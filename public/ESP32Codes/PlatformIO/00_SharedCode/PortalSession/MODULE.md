# PortalSession

Provide bounded station startup and captive DNS helpers for synchronous Arduino portals. Products own their credentials, fallback policy, routes, server type and persistence.

WebFastLed and ESP32WebsiteControlledPWM use StationStartup.h at boot. startStation switches to station mode and waits up to the supplied timeout in milliseconds, polling at the caller's interval. The helper does not reconnect or launch an AP. For Ember's ongoing reconnect policy see WifiPortalLite.

CogworksMiniESP32C3 and PWM use captive after AP startup. It returns false if address setup or wildcard DNS fails. Call service only with a synchronous HTTP server. field accepts whole unsigned decimal values in an inclusive range without allocating or changing the result on failure.

Costs are caller-owned networking objects, small stack locals and firmware code. Run node _tooling/test-modules.js portal-session, rebuild all three C3 consumers and check real DNS, timeouts, AP fallback and invalid settings. Export the legacy Arduino PWM variant again after changes.
