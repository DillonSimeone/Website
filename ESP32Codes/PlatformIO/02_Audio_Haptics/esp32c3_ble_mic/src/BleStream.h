#pragma once

#include "AdpcmEncoder.h"

bool beginStream();
bool streaming();
void enqueuePacket(const AdpcmPacket& packet);
