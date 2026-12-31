"""Run after USB installation of A. Never choose a serial port automatically."""
import argparse
import hashlib
import ipaddress
import os
from pathlib import Path
import socket
import struct
import time
import serial
from serial.tools.list_ports import comports

root = Path(__file__).parent
build = root / ".pio" / "build"
a = (build / "esp32c3/firmware.bin").read_bytes()
b = (build / "esp32c3-trial/firmware.bin").read_bytes()


def elf(image):
    if image[32:36] != bytes.fromhex("3254cdab"):
        raise ValueError("Unexpected image header")
    return image[176:208].hex()


def run(port, lan):
    if not any(p.device == port and (p.vid, p.pid) == (0x303A, 0x1001) for p in comports()):
        raise SystemExit("Expected explicit Espressif USB port")
    deadline = time.monotonic() + 310
    phase = "initial"
    payload = None
    with serial.Serial(port, 115200, timeout=1, write_timeout=30) as usb:
        while time.monotonic() < deadline:
            line = usb.readline().decode("ascii", "ignore").strip()
            if line in ("@FAILED", "@NO_LAN"):
                raise SystemExit(line)
            if line.startswith("@LAN ") and phase == "send" and lan:
                ip = ipaddress.IPv4Address(line.split()[1])
                if not ip.is_private or ip.is_loopback or ip.is_link_local:
                    raise SystemExit("Expected a local LAN")
                with socket.create_connection((str(ip), 35187), 15) as conn:
                    conn.settimeout(90)
                    conn.sendall(payload)
                phase = "staging"
            elif line == "@USB" and phase == "send" and not lan:
                usb.write(payload)
                phase = "staging"
            elif line.startswith("@OTA "):
                _, event, slot, state, other, digest = line.split()
                print(event, slot, state, other, digest, flush=True)
                if event == "READY" and phase in ("initial", "validating"):
                    expected = ("app0", "-1", elf(a)) if phase == "initial" else ("app1", "2", elf(a))
                    if (slot, state, digest) != expected:
                        raise SystemExit("Wrong initial A")
                    payload = a if phase == "initial" else b
                    ssid = os.environ["BENCH_SSID"] if lan else ""
                    password = os.environ["BENCH_PASS"] if lan else ""
                    fields = ["LAN" if lan else "USB", ssid, password]
                    if any("\n" in x or "\r" in x for x in fields):
                        raise SystemExit("Invalid network input")
                    usb.write(("\n".join(fields) + "\n").encode() +
                              struct.pack("<I", len(payload)) + hashlib.sha256(payload).digest())
                    phase = "send"
                elif event == "STAGED" and phase == "staging" and digest == elf(a) and other == "0":
                    phase = "validating" if payload is a else "boot"
                elif event == "PENDING" and phase in ("boot", "pending") and (
                        slot, state, other, digest) == ("app0", "1", "2", elf(b)):
                    phase = "pending"
                elif event == "READY" and phase == "pending" and (
                        slot, state, other, digest) == ("app1", "2", "4", elf(a)):
                    print("PASS", "Wi-Fi" if lan else "USB", "A valid, B pending then aborted, original A restored")
                    return
                elif event in ("UNSAFE", "UNREGISTERED") or (event == "READY" and phase != "send"):
                    raise SystemExit("Unexpected boot sequence")
    raise SystemExit("Incomplete rollback evidence")


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("port")
    parser.add_argument("--lan", action="store_true")
    args = parser.parse_args()
    run(args.port, args.lan)
