"""Deterministic serial re-enumeration without pyserial or hardware."""
import runpy
from pathlib import Path

listen = runpy.run_path(str(Path(__file__).with_name("serial-monitor.py")))["listen"]


class FakeSerial:
    SerialException = OSError
    attempts = 0
    delivered = False

    def Serial(self, port, baud, timeout):
        assert port is None and baud == 115200 and timeout == 0.1
        self.attempts += 1
        self.rts = self.dtr = True
        return self

    def __enter__(self):
        return self

    def __exit__(self, *args):
        pass

    def open(self):
        assert self.port == "COM-test" and not self.rts and not self.dtr
        if self.attempts != 4:
            raise OSError("not ready")

    def read(self, count):
        if self.delivered:
            raise OSError("unplugged")
        self.delivered = True
        return b"app started"


times = [0]
serial = FakeSerial()
messages = []
output = []
result = listen(serial, "COM-test", 115200, output.append, messages.append,
                lambda: times[-1], lambda seconds: times.append(times[-1] + seconds))
assert result == 1 and output == [b"app started"]
assert serial.attempts == 44 and times[-1] == 10.75
assert len(messages) == 4 and messages[1] == "Connected to COM-test"
