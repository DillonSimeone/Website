"""Capture a bounded restart trial after a native USB upload. No reset or flash."""
import argparse
import time
from pathlib import Path
import serial
from serial.tools.list_ports import comports


def capture(port):
    deadline = time.monotonic() + 260
    last = ""
    completed = 0
    with Path(".pio/usb-trial.log").open("w", encoding="ascii") as log:
        while time.monotonic() < deadline:
            if not any(p.device == port and (p.vid, p.pid) == (0x303A, 0x1001) for p in comports()):
                time.sleep(0.2)
                continue
            try:
                with serial.Serial(port, 115200, timeout=1) as stream:
                    while time.monotonic() < deadline:
                        line = stream.readline().decode("ascii", "ignore").strip()
                        if not line.startswith(("@C3BOOT ", "@RESTART ", "rst:")):
                            continue
                        print(line, file=log, flush=True)
                        if line.startswith("@RESTART "):
                            if last != line:
                                print(line, flush=True)
                                last = line
                            if line.endswith("FAIL"):
                                raise SystemExit("Device rejected reset or retained state")
                            if line == "@RESTART 20 20 DONE":
                                completed += 1
                                if completed >= 4:
                                    return
            except serial.SerialException:
                time.sleep(0.2)
    raise SystemExit("Incomplete restart run")


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("port")
    capture(parser.parse_args().port)
