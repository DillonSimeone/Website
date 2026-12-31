"""Send one command per healthy boot. Reject missing evidence and unsolicited resets."""
from pathlib import Path
import argparse
import time
import serial
from serial.tools.list_ports import comports

here = Path(__file__).parent
cache = here / ".pio"
image = cache / (cache / "stage.txt").read_text().strip() / ".pio/build/esp32c3/firmware.bin"
digest = image.read_bytes()[176:208].hex()


def require(test, message):
    if not test:
        raise SystemExit(message)


def run(port):
    require(any(p.device == port and (p.vid, p.pid) == (0x303a, 0x1001) for p in comports()), "Wrong USB port")
    with serial.Serial(port, 115200, timeout=1) as usb, (cache / "trial.log").open("w") as log:
        start = time.monotonic()
        trial = ""
        ages = set()
        stalled_at = None
        frozen = []
        marker = False
        known = False
        last_ms = 0
        pattern = None
        while time.monotonic() - start < 260:
            line = usb.readline().decode("ascii", "ignore").strip()
            now = time.monotonic()
            if line.startswith("@C3BOOT "):
                require(line.split()[3] == digest, "Unexpected image")
                known = True
                continue
            if "Ember runtime stalled" in line:
                require(stalled_at is not None, "Uncommanded panic")
                duration = now - stalled_at
                require(58 <= duration <= 64, "Unexpected watchdog interval")
                print("Watchdog panic after %.2f s" % duration, flush=True)
                marker = True
            if line.startswith("@STALL "):
                require(line.split()[1] == trial, "Invalid injection")
                stalled_at = now
            if not line.startswith(("@CHECK ", "@STALL ")) and "Ember runtime stalled" not in line:
                continue
            print("%.3f" % (now - start), line, file=log, flush=True)
            if not line.startswith("@CHECK "):
                continue
            fields = line.split(maxsplit=8)
            ms, reason, hygiene, ready, frames, brightness, age = map(int, fields[1:8])
            name = fields[8]
            if ms < last_ms:
                if trial == "D":
                    require(ages == {86399000, 86400000, 86500000, 86679000}, "Missing age or quiet boundary")
                    require(reason == 3 and hygiene and brightness == 37 and name == pattern, "Bad RTC handoff")
                    print("PASS daily restart, activity deferral and RTC restore", name, brightness, flush=True)
                    trial = "after-D"
                elif trial in ("L", "R"):
                    require(marker and reason == 4 and not hygiene, "Expected panic, never hygiene")
                    require(brightness == 14, "Unexpected persistence")
                    if trial == "R":
                        require(len(frozen) >= 50 and len(set(frozen[2:])) == 1, "Renderer did not stop")
                    print("PASS", trial, "panic boot, settings restored", flush=True)
                    trial = "after-" + trial
                    marker = False
                    stalled_at = None
                else:
                    raise SystemExit("Unexpected boot")
                known = False
            last_ms = ms
            if trial == "R" and stalled_at:
                frozen.append(frames)
            if trial == "D" and age:
                if age not in ages:
                    print("Age", age, "ms", name, brightness, flush=True)
                ages.add(age)
                require(name != initial and brightness == 37, "Test state missing")
                pattern = name
            if ready and known and frames and trial in ("", "after-D", "after-L", "after-R"):
                if trial == "after-R":
                    print("PASS recovered, rendering again", digest, flush=True)
                    return
                if not trial:
                    initial = name
                    require(not hygiene and brightness == 14, "Unexpected baseline")
                trial = {"": "D", "after-D": "L", "after-L": "R"}[trial]
                print("Sending", trial, "at", ms, "ms", flush=True)
                usb.write(trial.encode())
        raise SystemExit("Incomplete run")


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("port")
    run(parser.parse_args().port)
