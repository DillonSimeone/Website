"""Bounded, read-only serial capture for uploader acceptance."""
import sys
import time

import serial


def capture(port, output, bench=False):
    deadline = time.monotonic() + 4
    while True:
        stream = serial.Serial(port=None, baudrate=115200, timeout=0.1)
        stream.dtr = not bench
        stream.rts = False
        stream.port = port
        try:
            stream.open()
            break
        except serial.SerialException:
            stream.close()
            if time.monotonic() >= deadline:
                raise
            time.sleep(0.2)
    try:
        deadline = time.monotonic() + 18
        while time.monotonic() < deadline:
            data = stream.read(512)
            if data:
                output.write(data)
                output.flush()
    finally:
        stream.close()


if __name__ == "__main__":
    capture(sys.argv[1], sys.stdout.buffer, sys.argv[2:] == ["bench"])
