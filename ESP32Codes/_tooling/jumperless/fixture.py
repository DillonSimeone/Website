"""SuperMini V5 fixture. Default operation only inspects the active matrix."""
import argparse
import ast
from concurrent.futures import ThreadPoolExecutor
import json
import subprocess
import re
import time
from pathlib import Path

import serial
from serial.tools import list_ports

ROWS = {"5V": 1, "GND": 2, "3V3": 3, "4": 4, "3": 5, "2": 6, "1": 7, "0": 8,
        "5": 31, "6": 32, "7": 33, "8": 34, "9": 35, "10": 36, "20": 37, "21": 38}


def interfaces(ports):
    boards = [p for p in ports if (p.vid, p.pid) == (0x1D50, 0xACAB)]
    if len(boards) != 4:
        raise RuntimeError("Expected exactly one V5 with four USB interfaces")
    found = {}
    for port in boards:
        match = re.search(r":(?:x|\d+)\.(\d+)$", port.location or "")
        if match:
            found[int(match[1])] = port.device
    if not {2, 4}.issubset(found):
        raise RuntimeError("Missing UART or Raw REPL interface metadata")
    return found[4], found[2]


def execute(port, source, timeout_s=10):
    port.reset_input_buffer()
    port.write(b"\x01")
    if b"raw REPL" not in port.read_until(b">", 512):
        raise RuntimeError("No Raw REPL handshake")
    try:
        for i in range(0, len(source), 128):
            port.write(source[i:i + 128].encode("ascii"))
            time.sleep(0.01)
        port.write(b"\x04")
        deadline = time.monotonic() + timeout_s
        data = bytearray()
        while time.monotonic() < deadline and len(data) < 8192:
            data.extend(port.read(max(1, port.in_waiting)))
            if data.endswith(b"\x04\x04>"):
                break
        if not data.startswith(b"OK") or not data.endswith(b"\x04\x04>"):
            raise RuntimeError("Raw REPL error, inspect the board before retrying: " + repr(data[-400:]))
        return data[2:-3].decode().strip()
    finally:
        port.write(b"\x02")


def snapshot(control):
    code = """import jumperless as j
print([j.get_net_nodes(i) for i in range(1,j.get_num_nets()+1) if j.get_net_nodes(i)])"""
    nets = ast.literal_eval(execute(control, code))
    if (len(nets) < 5 or nets[:3] != ["GND", "TOP_R", "BOT_R"] or
            nets[3] not in ("DAC_0", "DAC_0,BUF_IN") or nets[4] != "DAC_1" or
            any(net not in ("GP_7,D2", "GP_8,D3") for net in nets[5:])):
        raise RuntimeError("Unexpected nets, leave routing untouched")
    return nets


def observe(control, rx, source):
    # The matrix program owns the timeout even if the host disconnects.
    with ThreadPoolExecutor(max_workers=1) as pool:
        reader = pool.submit(execute, control, source, 132)
        log = bytearray()
        print("Waiting for V5 RX route. Reset the independently powered bench when ready.", flush=True)
        while not reader.done():
            log.extend(rx.read(512))
            if len(log) > 262144:
                raise RuntimeError("Unexpected serial volume")
        result = reader.result()
        if "RESTORED" not in result:
            raise RuntimeError("Check matrix restoration")
        directory = Path(__file__).resolve().parents[1] / "bench" / "restart"
        capture = directory / ".pio" / "capture.log"
        capture.parent.mkdir(exist_ok=True)
        capture.write_bytes(log)
        subprocess.run(["node", str(directory / "verify.js"), str(capture)], check=True)


def run(mode):
    repl, uart = interfaces(list_ports.comports())
    print(json.dumps({"repl": repl, "uart": uart, "rows": ROWS}))
    source = Path(__file__).with_name("matrix.py").read_text(encoding="ascii")
    with serial.Serial(repl, 115200, timeout=1, write_timeout=2) as control:
        time.sleep(0.4)
        program = "mode = " + repr(mode) + "\n"
        if mode == "inspect":
            print(execute(control, program + source))
            return
        original = snapshot(control)
        program += "original = " + repr(original) + "\n" + source
        with serial.Serial(uart, 115200, timeout=0.3) as rx:
            time.sleep(0.85)
            rx.reset_input_buffer()
            if mode == "observe":
                return observe(control, rx, program)
            result = execute(control, program)
            print(result)
            log = rx.read(4096)
            if "RESTORED" not in result or b"ESP-ROM:esp32c3" not in log:
                raise RuntimeError("Missing clean restoration or ESP32-C3 ROM identity")
            if mode == "download" and b"waiting for download" not in log:
                raise RuntimeError("ROM did not report download mode")
            print("ESP32-C3 ROM detected", "download" if b"waiting for download" in log else "normal")
            if b"invalid header" in log:
                print("Invalid application header")


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("mode", nargs="?", default="inspect", choices=["inspect", "boot", "download", "observe"])
    run(parser.parse_args().mode)
