#!/usr/bin/env python3
"""
rustyCaller Local Control Server
Zero-dependency HTTP server bridging the rustyCaller UI to Unsloth Studio (127.0.0.1:8888/v1).
"""

import argparse
import http.server
import json
import os
import socketserver
import time
import urllib.error
import urllib.request

BASE_DIR = os.path.dirname(os.path.abspath(__file__))
DEFAULT_LLM_URL = "http://127.0.0.1:8888/v1"

AGENT_SYSTEM_PROMPT = """You are a concise, natural-sounding phone call assistant calling on behalf of the user.
Speak like a normal human on the phone: short, polite, direct sentences (1-2 sentences max).
When speaking numbers (account numbers, card numbers, PINs), write them clearly as digits or grouped words suitable for TTS.
NEVER say you are an AI or assistant unless directly asked.

Each turn you receive:
- GOAL: What to accomplish on this call.
- USER_DATA: Verified facts you may share when requested.
- NOTEPAD: Your current structured memory from earlier in the call.
- CALLER_SAID: The latest thing the other party just said.

Respond in EXACTLY 3 lines in this exact order (no markdown, no extra text):
SAY: <exact words to speak out loud next>
NOTEPAD: <valid single-line JSON: {"step":"...","verified_account":true/false,"verified_card":true/false,"pin_updated":true/false,"notes":"..."}>
STATUS: <in_progress or completed or blocked>"""


def http_json(url: str, payload: dict = None, timeout: int = 120):
    headers = {"Content-Type": "application/json"}
    data = json.dumps(payload).encode("utf-8") if payload is not None else None
    req = urllib.request.Request(url, data=data, headers=headers, method="POST" if payload is not None else "GET")
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        return json.loads(resp.read().decode("utf-8", errors="replace"))


def stream_say_first(base_url: str, model: str, messages: list, timeout: int = 90):
    url = base_url.rstrip("/") + "/chat/completions"
    payload = {
        "model": model,
        "messages": messages,
        "temperature": 0.2,
        "max_tokens": 450,
        "stream": True,
    }
    req = urllib.request.Request(
        url,
        data=json.dumps(payload).encode("utf-8"),
        headers={"Content-Type": "application/json"},
        method="POST",
    )
    t_start = time.perf_counter()
    ttft_ms = None
    speak_ready_ms = None
    chunks = []
    acc = ""

    with urllib.request.urlopen(req, timeout=timeout) as resp:
        for raw_line in resp:
            line = raw_line.decode("utf-8", errors="replace").strip()
            if not line.startswith("data:"):
                continue
            data_str = line[5:].strip()
            if data_str == "[DONE]":
                break
            try:
                obj = json.loads(data_str)
            except json.JSONDecodeError:
                continue
            delta = obj.get("choices", [{}])[0].get("delta", {})
            content = delta.get("content")
            if content:
                now_ms = (time.perf_counter() - t_start) * 1000.0
                if ttft_ms is None:
                    ttft_ms = now_ms
                chunks.append(content)
                acc += content
                if speak_ready_ms is None and "SAY:" in acc:
                    after_say = acc.split("SAY:", 1)[1]
                    if "\n" in after_say:
                        speak_ready_ms = now_ms

    total_ms = (time.perf_counter() - t_start) * 1000.0
    if ttft_ms is None:
        ttft_ms = total_ms
    if speak_ready_ms is None:
        speak_ready_ms = total_ms
    return "".join(chunks), ttft_ms, speak_ready_ms, total_ms


def parse_say_first(raw_text: str, prev_notepad: dict):
    spoken = ""
    notepad = prev_notepad
    status = "in_progress"
    for line in raw_text.splitlines():
        s = line.strip()
        if s.upper().startswith("SAY:"):
            spoken = s[4:].strip()
        elif s.upper().startswith("NOTEPAD:"):
            try:
                parsed = json.loads(s[8:].strip())
                if isinstance(parsed, dict):
                    notepad = parsed
            except json.JSONDecodeError:
                pass
        elif s.upper().startswith("STATUS:"):
            st = s[7:].strip().lower()
            if st in ("in_progress", "completed", "blocked"):
                status = st
    if not spoken:
        spoken = raw_text.strip()
    return spoken, notepad, status


class RustyCallerHandler(http.server.SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=BASE_DIR, **kwargs)

    def log_message(self, format, *args):
        pass

    def _send_json(self, code: int, obj: dict):
        body = json.dumps(obj).encode("utf-8")
        self.send_response(code)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def _read_json(self) -> dict:
        length = int(self.headers.get("Content-Length", "0"))
        raw = self.rfile.read(length) if length > 0 else b"{}"
        return json.loads(raw.decode("utf-8"))

    def do_GET(self):
        if self.path == "/api/models":
            try:
                data = http_json(f"{DEFAULT_LLM_URL}/models", timeout=10)
                self._send_json(200, data)
            except Exception as exc:
                self._send_json(502, {"error": str(exc)})
            return
        if self.path == "/api/benchmarks":
            bdir = os.path.join(BASE_DIR, "benchmarks")
            reports = []
            if os.path.isdir(bdir):
                for name in sorted(os.listdir(bdir)):
                    if name.endswith(".json"):
                        try:
                            with open(os.path.join(bdir, name), "r", encoding="utf-8") as f:
                                reports.append({"file": name, "data": json.load(f)})
                        except Exception:
                            pass
            self._send_json(200, {"reports": reports})
            return
        if self.path == "/":
            self.path = "/index.html"
        return super().do_GET()

    def do_POST(self):
        try:
            body = self._read_json()
        except Exception as exc:
            self._send_json(400, {"error": f"Invalid JSON: {exc}"})
            return

        if self.path == "/api/warmup":
            base_url = body.get("base_url", DEFAULT_LLM_URL).rstrip("/")
            model = body.get("model", "")
            t0 = time.perf_counter()
            try:
                http_json(
                    f"{base_url}/chat/completions",
                    {
                        "model": model,
                        "messages": [{"role": "user", "content": "Reply with OK."}],
                        "temperature": 0.0,
                        "max_tokens": 4,
                        "stream": False,
                    },
                    timeout=120,
                )
                self._send_json(200, {"ok": True, "warmup_ms": round((time.perf_counter() - t0) * 1000.0, 1)})
            except Exception as exc:
                self._send_json(502, {"ok": False, "error": str(exc)})
            return

        if self.path == "/api/turn":
            base_url = body.get("base_url", DEFAULT_LLM_URL).rstrip("/")
            model = body.get("model", "")
            goal = body.get("goal", "")
            user_data = body.get("user_data", {})
            notepad = body.get("notepad", {})
            caller_said = body.get("caller_said", "")

            user_prompt = (
                f"GOAL: {goal}\n"
                f"USER_DATA: {json.dumps(user_data)}\n"
                f"NOTEPAD: {json.dumps(notepad)}\n"
                f"CALLER_SAID: {caller_said}"
            )
            messages = [
                {"role": "system", "content": AGENT_SYSTEM_PROMPT},
                {"role": "user", "content": user_prompt},
            ]
            try:
                raw_out, ttft_ms, speak_ready_ms, total_ms = stream_say_first(base_url, model, messages)
                spoken, next_notepad, status = parse_say_first(raw_out, notepad)
                self._send_json(
                    200,
                    {
                        "spoken_reply": spoken,
                        "notepad": next_notepad,
                        "status": status,
                        "ttft_ms": round(ttft_ms, 1),
                        "speak_ready_ms": round(speak_ready_ms, 1),
                        "total_ms": round(total_ms, 1),
                        "raw": raw_out,
                    },
                )
            except Exception as exc:
                self._send_json(502, {"error": str(exc)})
            return

        self._send_json(404, {"error": "Unknown endpoint"})


class ReusableTCPServer(socketserver.ThreadingMixIn, socketserver.TCPServer):
    allow_reuse_address = True


def main():
    parser = argparse.ArgumentParser(description="rustyCaller local UI server")
    parser.add_argument("--port", type=int, default=8765)
    args = parser.parse_args()
    with ReusableTCPServer(("127.0.0.1", args.port), RustyCallerHandler) as httpd:
        print(f"rustyCaller UI running at http://127.0.0.1:{args.port}")
        httpd.serve_forever()


if __name__ == "__main__":
    main()
