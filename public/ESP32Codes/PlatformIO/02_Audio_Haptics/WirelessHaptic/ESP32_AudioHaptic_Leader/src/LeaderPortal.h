#pragma once
#include "LeaderEngine.h"

#ifndef ENABLE_WEB_UI
#define ENABLE_WEB_UI 1
#endif

#if ENABLE_WEB_UI
void setupWebUI(Config& config, const LeaderEngine& engine);
void servicePortal(bool buttonHigh, uint32_t nowMs);
#else
inline void setupWebUI(Config&, const LeaderEngine&) {}
inline void servicePortal(bool, uint32_t) {}
#endif
