"""C3Bench v1. Aggregate ADC data only, never audio samples."""
from dataclasses import dataclass
from math import isfinite
from statistics import median
import time


COLORS = ("red", "green", "blue", "white", "off")


@dataclass(frozen=True)
class Frame:
    sequence: int
    uptime_ms: int
    minimum: int
    maximum: int
    clipped: int
    late: int
    rms: float
    low: float
    high: float
    color: str


def parse(line):
    if not line.startswith(b"@C3BENCH "):
        return None
    fields = line.decode("ascii").split()
    if len(fields) != 12 or fields[1] != "1" or fields[-1] not in COLORS:
        raise ValueError("Unexpected C3Bench firmware or truncated serial record")
    frame = Frame(*map(int, fields[2:8]), *map(float, fields[8:11]), fields[-1])
    if not (0 < frame.sequence <= 0xffffffff and 0 < frame.uptime_ms <= 0xffffffff
            and 0 <= frame.minimum <= frame.maximum <= 4095
            and 0 <= frame.clipped <= 800 and 0 <= frame.late <= 800
            and all(isfinite(x) and 0 <= x <= 4096 for x in (frame.rms, frame.low, frame.high))):
        raise ValueError("Invalid C3Bench readings")
    return frame


class Reader:
    def __init__(self, stream):
        self.stream = stream
        self.last = None

    def next(self):
        deadline = time.monotonic() + 3
        while time.monotonic() < deadline:
            line = self.stream.readline(192)
            if b"Guru Meditation" in line or b"Brownout detector" in line:
                raise ValueError("Board fault during measurement")
            frame = parse(line)
            if frame:
                if self.last and (frame.sequence != self.last.sequence + 1
                                  or not 180 <= frame.uptime_ms - self.last.uptime_ms <= 500):
                    raise ValueError("Missing frame or restart. Close other monitors and retry.")
                self.last = frame
                return frame
        raise ValueError("No C3Bench records. Check firmware, USB and port. Try RESET once.")

    def collect(self, count):
        return [self.next() for _ in range(count)]

    def sync(self):
        self.stream.reset_input_buffer()
        self.last = None
        self.collect(2)

    def led(self):
        self.sync()
        if self.last.color != "off":
            raise ValueError("A previous sequence is still running. Wait for off and retry.")
        self.stream.write(b"BENCHLED\n")
        observed = []
        for _ in range(36):
            frame = self.next()
            if not observed and frame.color == "off":
                continue
            if not observed or observed[-1]["color"] != frame.color:
                observed.append({"color": frame.color, "ms": frame.uptime_ms})
            if frame.color == "off":
                break
        durations = [b["ms"] - a["ms"] for a, b in zip(observed, observed[1:])]
        passed = tuple(item["color"] for item in observed) == COLORS and all(900 <= n <= 1550 for n in durations)
        return {"sequence": "pass" if passed else "fail", "steps": observed, "visual": "pending"}


def summary(frames):
    return {
        "min": min(f.minimum for f in frames),
        "max": max(f.maximum for f in frames),
        "samples": len(frames) * 800,
        "clipped": sum(f.clipped for f in frames),
        "late": sum(f.late for f in frames),
        "medianRms": median(f.rms for f in frames),
        "peakRms": max(f.rms for f in frames),
    }


def fault(frames):
    stats = summary(frames)
    if stats["min"] >= 4091:
        return "GPIO 3 stuck HIGH. Check MAX4466 OUT on GPIO 3, GND on GPIO 4, 3V3 and fixture firmware."
    if stats["max"] <= 4:
        return "GPIO 3 stuck LOW. Check the GPIO 4 return, GPIO 3 signal and 3V3 supply."
    if stats["max"] - stats["min"] < 3:
        return "ADC input is flat."
    if stats["clipped"] > stats["samples"] * 0.01:
        return "More than 1% of samples clipped. Check bias and gain."
    if stats["late"] > stats["samples"] * 0.01:
        return "Sampling deadlines missed. Repeat the measurement."
    return None


def assess(quiet, bursts, recovery, mode, gap):
    reference = median(f.rms for f in quiet)
    threshold = max(reference * 2, reference + 4, max(f.rms for f in quiet) * 1.2)
    error = fault(quiet) or fault(gap) or fault(recovery)
    results = []
    for i, group in enumerate(bursts):
        error = error or fault(group)
        hits = 0
        for frame in group:
            wanted, other = (frame.low, frame.high) if i == 0 else (frame.high, frame.low)
            if frame.rms >= threshold and (mode != "tones" or wanted >= max(4, 3 * other, frame.rms * 0.5)):
                hits += 1
        results.append({**summary(group), "hits": hits})
    if not error and (len(results) != 2 or any(result["hits"] < 2 for result in results)):
        error = "Both stimulus intervals need two clear responses. Try speaking near the mic."
    if not error and median(f.rms for f in gap) >= threshold:
        error = "No quiet interval between stimuli."
    if not error and median(f.rms for f in recovery) > max(reference * 1.5, reference + 3):
        error = "Sound level did not return to baseline."
    return {"mode": mode, "status": "fail" if error else "pass",
            "detail": error or "Two responses followed by quiet recovery",
            "thresholdRms": round(threshold, 2), "quiet": summary(quiet),
            "bursts": results, "gap": summary(gap), "recovery": summary(recovery)}
