#pragma once
#include "Patterns.h"
#include <ArduinoJson.h>

namespace haxel::patterns {

// The returned JSON owns its strings even after a custom pattern is replaced.
void serializeCustomPatterns(const core::PatternRegistry& registry, JsonDocument& doc);

} // namespace haxel::patterns
