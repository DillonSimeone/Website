"""Run a guided fixture test. Never reset or flash a port."""
import argparse
from datetime import datetime, timezone
import json
import math
from pathlib import Path
import struct
import sys
import tempfile
import wave

import serial
from serial.tools import list_ports

from measure import Reader, assess, fault, summary


def stimulus(folder, hz):
    import winsound
    audio = Path(folder) / "stimulus.wav"
    with wave.open(str(audio), "wb") as wav:
        wav.setparams((1, 2, 16000, 0, "NONE", "NONE"))
        for i in range(32000):
            fade = min(1, i / 160, (31999 - i) / 160)
            sample = int(5000 * fade * math.sin(2 * math.pi * hz * i / 16000))
            wav.writeframesraw(struct.pack("<h", sample))
    winsound.PlaySound(str(audio), winsound.SND_FILENAME | winsound.SND_ASYNC | winsound.SND_NODEFAULT)


def microphone(reader, mode):
    print("Quiet now for 3 seconds.", flush=True)
    reader.sync()
    quiet = reader.collect(14)
    issue = fault(quiet)
    if issue or mode == "inspect":
        return {"status": "fail" if issue else "pending", "quiet": summary(quiet),
                "detail": issue or "No stimulus requested", "mode": mode}
    bursts = []
    gaps = []
    with tempfile.TemporaryDirectory() as folder:
        for hz in (700, 1200):
            if mode == "voice":
                print("Speak or hum now for 2 seconds!", flush=True)
            else:
                print("Playing test signal. Keep the phone beside the mic.", flush=True)
                stimulus(folder, hz)
            try:
                reader.collect(2)
                bursts.append(reader.collect(9))
            finally:
                if mode != "voice":
                    import winsound
                    winsound.PlaySound(None, 0)
            print("Quiet again.", flush=True)
            reader.collect(3)
            gaps.append(reader.collect(6))
        recovery = reader.collect(12)
    return assess(quiet, bursts, recovery, mode, gaps[0])


def choose_port(port):
    ports = [p.device for p in list_ports.comports() if (p.vid, p.pid) == (0x303a, 0x1001)]
    if not ports:
        raise ValueError("No Espressif native USB board found.")
    if not port:
        print("Native USB ports:", ", ".join(ports))
        port = input("Enter the C3Bench port (for example COM6): ").strip().upper()
    if port not in ports:
        raise ValueError("Select one listed USB port.")
    return port


def run():
    parser = argparse.ArgumentParser()
    parser.add_argument("--port")
    parser.add_argument("--mode", choices=("voice", "phone", "tones", "inspect"))
    parser.add_argument("--json", action="store_true")
    args = parser.parse_args()
    if args.json:
        if not args.mode or not args.port or args.mode == "voice":
            parser.error("Noninteractive mode and port required")
        sys.stdout = sys.stderr
    port = choose_port(args.port)
    interactive = args.mode is None
    report = {"version": 1, "port": port, "started": datetime.now(timezone.utc).isoformat()}
    stream = serial.Serial(None, 115200, timeout=0.3, write_timeout=1)
    stream.dtr = False
    stream.rts = False
    stream.port = port
    with stream:
        reader = Reader(stream)
        if interactive:
            input("Watch GPIO 5 for red, green, blue, white, then off. Press Enter to begin.")
        report["led"] = led = reader.led()
        print("LED command sequence:", led["sequence"])
        if interactive:
            answer = input("Did all colors appear in that order and turn off? [y/n/Enter to skip] ")
            led["visual"] = {"y": "pass", "n": "fail"}.get(answer.strip().lower(), "pending")
        mode = args.mode
        if interactive:
            print("Mic options: Enter = speak twice, P = phone vibration, T = speaker tones, I = inspect only.")
            print("P and T play two short tones on the default Windows output at its existing volume.")
            mode = {"p": "phone", "t": "tones", "i": "inspect"}.get(input("Choice: ").strip().lower(), "voice")
        report["mic"] = mic = microphone(reader, mode)
    print("GPIO 3 quiet readings:", mic["quiet"])
    print("Microphone:", mic["status"], mic["detail"])
    report["finished"] = datetime.now(timezone.utc).isoformat()
    checks = (led["sequence"], led["visual"], mic["status"])
    report["status"] = "fail" if "fail" in checks else "pending" if "pending" in checks else "pass"
    if args.json:
        print(json.dumps(report), file=sys.__stdout__)
        return 0
    folder = Path(__file__).resolve().parents[2] / "PlatformIO/01_Starters_Tests/C3Bench/.pio/bench"
    folder.mkdir(parents=True, exist_ok=True)
    output = folder / datetime.now().strftime("bench-%Y%m%d-%H%M%S-%f.json")
    output.write_text(json.dumps(report, indent=2) + "\n", encoding="utf-8")
    print("Overall:", report["status"], "\nReport:", output)
    return {"pass": 0, "fail": 1, "pending": 2}[report["status"]]


if __name__ == "__main__":
    try:
        sys.exit(run())
    except (ValueError, OSError, RuntimeError, EOFError, KeyboardInterrupt) as exc:
        print("Test interrupted.", exc)
        sys.exit(3)
