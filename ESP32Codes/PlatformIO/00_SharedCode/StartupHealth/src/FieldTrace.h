#pragma once

#ifdef APOTHEOSIS_FIELD
#define C3_TRACE(...) ((void)0)
#define C3_TRACE_ROOM() 0
#else
#define C3_TRACE(...) __VA_ARGS__
#define C3_TRACE_ROOM() Serial.availableForWrite()
#endif
