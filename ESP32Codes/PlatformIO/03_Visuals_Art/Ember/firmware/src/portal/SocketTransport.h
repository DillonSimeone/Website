#pragma once

static void onWsEvent(AsyncWebSocket*, AsyncWebSocketClient* client,
                      AwsEventType type, void* arg, uint8_t* data, size_t len) {
    static constexpr size_t kMaxWsPayload = 4096;
    struct WsFragSlot {
        uint32_t clientId = 0;
        String   buf;
        bool     oversized = false;
    };
    static constexpr size_t kMaxFragClients = 4;
    static WsFragSlot fragSlots[kMaxFragClients];

    auto findOrClaimSlot = [&](uint32_t cid, bool create) -> WsFragSlot* {
        WsFragSlot* emptySlot = nullptr;
        for (size_t i = 0; i < kMaxFragClients; i++) {
            if (fragSlots[i].clientId == cid) return &fragSlots[i];
            if (!emptySlot && fragSlots[i].clientId == 0) emptySlot = &fragSlots[i];
        }
        if (create && emptySlot) {
            emptySlot->clientId = cid;
            emptySlot->buf = "";
            emptySlot->oversized = false;
            return emptySlot;
        }
        return nullptr;
    };

    if (type == WS_EVT_DISCONNECT) {
        if (client) {
            if (WsFragSlot* sl = findOrClaimSlot(client->id(), false)) {
                sl->clientId = 0;
                sl->buf = "";
                sl->oversized = false;
            }
        }
        return;
    }
    if (type == WS_EVT_CONNECT) {
        if (g_stateMu && xSemaphoreTake(g_stateMu, portMAX_DELAY) != pdTRUE) {
            return;
        }
        String name = g_currentName;
        String src  = g_currentSource;
        String err  = !g_lastError.isEmpty() ? g_lastError : g_audioError;
        if (g_stateMu) xSemaphoreGive(g_stateMu);

        sendStatus(client);
        // Also send current pattern code so the editor populates immediately
        JsonDocument loaded;
        loaded["type"]  = "loaded";
        loaded["name"]  = name;
        loaded["code"]  = src;
        loaded["error"] = err;
        String out; serializeJson(loaded, out);
        wsReplyClient(client, out);
        return;
    }
    if (type != WS_EVT_DATA || !arg || !client) return;

    AwsFrameInfo* info = (AwsFrameInfo*)arg;
    String msg;
    if (info->final && info->index == 0 && info->len == len) {
        if (info->len > kMaxWsPayload) {
            wsReplyClient(client, "{\"type\":\"compile\",\"success\":false,\"error\":\"payload too large\"}");
            return;
        }
        if (info->opcode != WS_TEXT) return;
        msg = String((const char*)data, len);
    } else {
        WsFragSlot* sl = findOrClaimSlot(client->id(), info->num == 0 && info->index == 0);
        if (!sl) return;
        if (info->num == 0 && info->index == 0) {
            sl->buf = "";
            sl->oversized = (info->len > kMaxWsPayload);
            if (sl->oversized) {
                wsReplyClient(client, "{\"type\":\"compile\",\"success\":false,\"error\":\"payload too large\"}");
                return;
            }
            if (info->opcode != WS_TEXT) {
                sl->clientId = 0;
                return;
            }
            sl->buf.reserve(info->len);
        } else {
            if (sl->oversized) {
                if (info->final && (info->index + len) >= info->len) {
                    sl->clientId = 0;
                    sl->oversized = false;
                }
                return;
            }
            if (info->num > 0 && info->index == 0 && info->opcode != WS_CONTINUATION && info->opcode != WS_TEXT) {
                sl->clientId = 0;
                sl->buf = "";
                return;
            }
        }
        if (sl->buf.length() + len > kMaxWsPayload) {
            sl->oversized = true;
            sl->buf = "";
            wsReplyClient(client, "{\"type\":\"compile\",\"success\":false,\"error\":\"payload too large\"}");
            if (info->final && (info->index + len) >= info->len) {
                sl->clientId = 0;
                sl->oversized = false;
            }
            return;
        }
        sl->buf.concat((const char*)data, len);
        if (!info->final || (info->index + len) < info->len) return;
        msg = std::move(sl->buf);
        sl->buf = "";
        sl->clientId = 0;
    }

    JsonDocument doc;
    if (deserializeJson(doc, msg)) return;
    String action = doc["action"] | "";
    handleSocketCommand(client, action, doc);
}
