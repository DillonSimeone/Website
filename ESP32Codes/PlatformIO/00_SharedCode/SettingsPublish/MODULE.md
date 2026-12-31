# SettingsPublish

Publish a complete settings file through a temporary sibling path. Used by Haxel config, runtime and custom patterns, Ember settings and pattern files, and WebFastLed settings.

Call saveText(fs, temp, destination, text) for an already serialized string or saveJson(fs, temp, destination, doc) for ArduinoJson. Both preserve the caller's serialization strategy. Text explicitly flushes, JSON closes after serialization. Use different paths on the same filesystem and serialize concurrent writers. The caller owns validation, schema migration, startup recovery and dirty flags.

Short writes or failed replacement return false and attempt temporary file removal. A failed open leaves the destination alone. Rename durability and flush behavior depend on the filesystem. No extra serialized copy or permanent buffer is allocated.

Run node _tooling/faults.js and node _tooling/regression.js. Rebuild both C3 flagship variants for each product plus WebFastLed. Check real interrupted saves separately.

## Live control writes

Include `WriteWindow.h` and use one `settingsPublish::WriteWindow` per settings stream. Under the state lock, first check dirty state and the quiet interval. Only then call `claim(millis())`. A denied claim leaves the newest edit dirty. A successful claim starts a five-second interval even if the write fails. Retry a failed attempt without replacing an edit that arrived during the write. Unsigned elapsed time handles the millis rollover. The gate uses a 32-bit timestamp and one flag, no heap or file handles.

Ember settings wait 250 ms after an edit, WebFastLed WebSocket brightness waits 500 ms and Haxel runtime waits 1000 ms. Edits apply live. A power cut before publication can discard the latest edits. The WebFastLed portal serializes explicit settings writes with its brightness service. Use a forced claim for an explicit save or shutdown. Keep schema migrations, named pattern uploads and staged reboot transactions synchronous. A generic saveText or saveJson call still reports actual publication, never a deferred success. Explicit save endpoints are outside the live control rate limit.

Host tests cover a slider drag across rollover, repeated pauses shorter than the write window, delayed retries, final value persistence and forced flushes. Use `node _tooling/test-modules.js webfastled-settings haxel-runtime ember-settings ember-audio-settings`.
