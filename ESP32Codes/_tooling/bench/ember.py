"""Read Ember's offline one-pixel profile after an explicit uploader reset."""
from datetime import datetime, timezone
import json
import re
from statistics import median, quantiles
import sys
import tempfile
import time



def timestamp():
    return datetime.now(timezone.utc).isoformat()


class Ember:
    def __init__(self, stream):
        self.stream = stream
        self.identity = None
        self.last = None

    def sample(self):
        deadline = time.monotonic() + 3
        while time.monotonic() < deadline:
            line = self.stream.readline(256).strip()
            if any(word in line.lower() for word in (b"panic", b"brownout detected", b"guru meditation", b"watchdog timeout")):
                raise ValueError("Boot fault")
            if line.startswith(b"@C3BOOT"):
                match = re.fullmatch(rb"@C3BOOT 1 ember-audio ([0-9a-f]{64}) ([0-9a-f]{8}) (1|2|3|11) [0-9]+ [0-9]+ ok", line)
                if not match or (self.identity and self.identity != match.groups()):
                    raise ValueError("Restart or unexpected boot")
                self.identity = match.groups()
            if not line.startswith(b"@EMBER"):
                continue
            tag, version, ms, writes, errors, mad, red, green, blue = line.split()
            ms, writes, errors, red, green, blue = map(int, (ms, writes, errors, red, green, blue))
            mad = float(mad)
            if (tag != b"@EMBER" or version != b"1" or errors or not 0 <= mad <= 65000
                    or red != 0 or not 0 <= green <= 63 or blue != 5 or writes < 1):
                raise ValueError("Unexpected output or RMT error")
            if self.last and (not 140 <= ms - self.last[0] <= 500 or writes <= self.last[1]):
                raise ValueError("Missing telemetry, reboot or stalled RMT")
            self.last = (ms, writes)
            return ms, writes, mad, green
        raise ValueError("No Ember fixture telemetry")

    def window(self, count):
        return [self.sample() for _ in range(count)]


def evaluate(groups):
    quiet = groups["quiet"]
    # A single ambient knock can saturate green. Use the upper quartile of
    # background readings and still require sustained, simultaneous responses.
    upper_mad = quantiles([f[2] for f in quiet], n=4, method="inclusive")[2]
    upper_green = quantiles([f[3] for f in quiet], n=4, method="inclusive")[2]
    mad_limit = max(1.8 * median(f[2] for f in quiet), upper_mad + 75)
    green_limit = max(8, upper_green + 5)
    windows = {}
    for name, frames in groups.items():
        windows[name] = {
            "medianMad": round(median(f[2] for f in frames), 1),
            "medianGreen": median(f[3] for f in frames),
            "samples": len(frames),
            "hits": sum(f[2] >= mad_limit and f[3] >= green_limit for f in frames),
            "firstMs": frames[0][0], "lastMs": frames[-1][0],
            "firstWrite": frames[0][1], "lastWrite": frames[-1][1]
        }
    if green_limit > 63 or windows["quiet"]["hits"] >= 4:
        return {"status": "inconclusive", "detail": "No stable baseline. Retry somewhere quieter.",
                "windows": windows, "madThreshold": mad_limit, "greenThreshold": green_limit}
    responses = all(windows[key]["hits"] >= 4 for key in ("first", "second"))
    recovered = all(windows[key]["medianMad"] < mad_limit and windows[key]["medianGreen"] < green_limit
                    and windows[key]["hits"] < 4
                    for key in ("gap", "recovery"))
    return {"status": "pass" if responses and recovered else "fail",
            "detail": "Two audio and green responses with recovery" if responses and recovered else
                      "Missing paired responses or quiet recovery",
            "windows": windows, "madThreshold": round(mad_limit, 2), "greenThreshold": green_limit}


def measure(port):
    from run import choose_port, serial, stimulus
    started = timestamp()
    stream = serial.Serial(None, 115200, timeout=0.25)
    stream.dtr = False
    stream.rts = False
    stream.port = choose_port(port)
    with stream, tempfile.TemporaryDirectory() as folder:
        reader = Ember(stream)
        reader.window(18)
        if not reader.identity:
            raise ValueError("Fresh Ember Audio boot required")
        groups = {"quiet": reader.window(16)}
        for name, hz in (("first", 700), ("second", 1200)):
            import winsound
            stimulus(folder, hz)
            try:
                reader.window(3)
                groups[name] = reader.window(9)
            finally:
                winsound.PlaySound(None, 0)
            reader.window(5)
            groups["gap" if name == "first" else "recovery"] = reader.window(10)
        elf, boot, reset = (s.decode("ascii") for s in reader.identity)
        return {**evaluate(groups), "version": 1, "project": "Ember", "env": "audio",
                "mode": "ember-phone", "started": started, "finished": timestamp(),
                "port": port, "elf": elf, "boot": boot, "reset": int(reset),
                "visual": "pending", "blue": 5, "rmtErrors": 0}


if __name__ == "__main__":
    print(json.dumps(measure(sys.argv[1])))
