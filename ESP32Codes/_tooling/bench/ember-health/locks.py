"""Observe a bounded Ember scheduler or tick lock on an explicit native USB port."""
import argparse
from pathlib import Path
import time
import serial
from serial.tools.list_ports import comports


def run(port, fault):
    cache = Path(__file__).parent / ".pio"
    stage = cache / (cache / "locks.txt").read_text().strip()
    digest = (stage / ".pio/build/esp32c3/firmware.bin").read_bytes()[176:208].hex()
    if not any(p.device == port and (p.vid, p.pid) == (0x303a, 0x1001) for p in comports()):
        raise SystemExit("Wrong USB port")
    sent = None
    armed = False
    limit = False
    evidence = []
    deadline = time.monotonic() + 58
    with serial.Serial(port, 115200, timeout=1) as usb:
        while time.monotonic() < deadline:
            line = usb.readline().decode("ascii", "ignore").strip()
            now = time.monotonic()
            if line.startswith("@LOCK " + fault):
                armed = True
                print(line, flush=True)
            if line.startswith("@LIMIT " + fault):
                limit = True
                print(line, flush=True)
            if armed and any(msg in line.lower() for msg in ("watchdog", "wdt", "panic", "stalled", "assert failed")):
                print(round(now - sent, 3), line[:130], flush=True)
            if not line.startswith("@C3BOOT "):
                continue
            parts = line.split()
            if len(parts) != 9 or parts[3] != digest or parts[8] != "ok":
                raise SystemExit("Unexpected image, boot status or reset intent")
            uptime, progress = map(int, parts[6:8])
            if not sent and uptime >= 12000 and progress:
                original = parts[4]
                sent = now
                usb.write(("LOCK-" + fault + "\n").encode())
                print(fault, digest, "trigger", uptime, progress, flush=True)
            elif armed and (limit or parts[4] != original):
                evidence.append((parts[4], progress))
                if len(evidence) == 1 or uptime >= 11000:
                    print("elapsed", round(now - sent, 3), "reason", parts[5], "uptime", uptime, "frames", progress, flush=True)
                if len(evidence) >= 3 and uptime >= 11000:
                    if len(set(x[0] for x in evidence)) != 1 or progress <= evidence[0][1]:
                        raise SystemExit("Unstable recovery")
                    if limit:
                        raise SystemExit("NO AUTOMATIC RECOVERY before cutoff")
                    if parts[5] not in ("4", "5", "6", "7"):
                        raise SystemExit("Unexpected reset reason")
                    print("PASS automatic recovery")
                    return
    raise SystemExit("Incomplete lock trial")


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("port")
    parser.add_argument("fault", choices=["TASKS", "TICK"])
    args = parser.parse_args()
    run(args.port, args.fault)
