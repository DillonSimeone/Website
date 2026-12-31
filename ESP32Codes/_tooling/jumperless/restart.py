"""Bounded restart campaign for the bare SuperMini only. Run from ESP32Codes."""
import argparse
import hashlib
import subprocess
import time
from pathlib import Path

import serial
from serial.tools import list_ports

from fixture import interfaces, snapshot

BENCH = Path(__file__).resolve().parents[1] / "bench" / "restart"
BUILD = BENCH / ".pio" / "restart" / "esp32c3"
IMAGES = [(0, "bootloader.bin"), (0x8000, "partitions.bin"), (0x10000, "firmware.bin")]


def images(profile):
    build = BUILD.with_name(profile)
    bins = [(addr, (build / name).read_bytes()) for addr, name in IMAGES]
    digest = hashlib.sha256((build / "firmware.elf").read_bytes()).digest()
    if bins[2][1][0xb0:0xd0] != digest or b"restart-bench" not in bins[2][1]:
        raise RuntimeError("Rebuild the dedicated restart bench")
    return bins


def program(uart, operation, bins):
    import esptool
    from esptool.targets.esp32c3 import ESP32C3ROM

    banner = uart.read(512)
    if b"ESP-ROM:esp32c3" not in banner or b"waiting for download" not in banner:
        raise RuntimeError("No C3 download banner")
    # The V5 services the UART between other matrix tasks. Allow time for
    # the ROM sync reply without changing esptool settings outside this process.
    esptool.loader.SYNC_TIMEOUT = 1.5
    chip = ESP32C3ROM(uart, baud=57600)
    time.sleep(0.3)
    chip.connect(mode="no-reset", attempts=5, warnings=False)
    print(chip.get_chip_description(), flush=True)
    esptool.attach_flash(chip)
    ids = [chip.flash_id(cache=False) for _ in range(3)]
    if chip.CHIP_NAME != "ESP32-C3" or ids != [0x164046] * 3:
        raise RuntimeError("Unexpected C3 or flash identity")
    if operation == "flash":
        for addr, payload in bins:
            print("Writing", len(payload), "bytes at", hex(addr), flush=True)
            esptool.write_flash(chip, [(addr, payload)], compress=True, no_progress=True)
    esptool.verify_flash(chip, bins)
    print("Verified bootloader, table and application", flush=True)


def check_serial(output):
    if b"BROWNOUT_RST" in output or b"brownout detector" in output.lower():
        raise RuntimeError("C3 reported brownout")
    if len(output) > 262144:
        raise RuntimeError("Unexpected serial volume")


def session(control, uart, source, operation, bins):
    control.reset_input_buffer()
    uart.reset_input_buffer()
    control.write(b"\x01")
    if b"raw REPL" not in control.read_until(b">"):
        raise RuntimeError("Raw REPL unavailable")
    for start in range(0, len(source), 128):
        control.write(source[start:start + 128])
        time.sleep(0.012)
    control.write(b"\x04")
    report = bytearray()
    output = bytearray()
    deadline = time.monotonic() + (132 if operation == "run" else 385)
    try:
        while time.monotonic() < deadline:
            report.extend(control.read(max(1, control.in_waiting)))
            if operation == "run" and uart.in_waiting:
                output.extend(uart.read(uart.in_waiting))
                check_serial(output)
            if report.endswith(b"\x04>"):
                break
            if operation != "run" and b"READY" in report:
                program(uart, operation, bins)
                break
    finally:
        if not report.endswith(b"\x04>"):
            control.write(b"\x03")
            until = time.monotonic() + 8
            while not report.endswith(b"\x04>") and time.monotonic() < until:
                report.extend(control.read(max(1, control.in_waiting)))
        if report.endswith(b"\x04>"):
            control.write(b"\x02")
        print(report.decode(errors="replace").strip())
        if operation == "run":
            capture = BENCH / ".pio" / "capture.log"
            capture.write_bytes(output)
        if b"RESTORED" not in report:
            raise RuntimeError("Inspect V5 routing before retrying")
    if b"MARGIN" in report or not report.endswith(b"\x04\x04>"):
        raise RuntimeError("Device aborted")
    if operation == "run":
        expected = b"@C3BOOT 1 restart-bench " + bins[2][1][0xb0:0xd0].hex().encode() + b" "
        if expected not in output:
            raise RuntimeError("Unexpected firmware in capture")
        subprocess.run(["node", str(BENCH / "verify.js"), str(capture)], check=True)
    elif b"READY" not in report:
        raise RuntimeError("No safe programming window")


def run(operation, profile):
    bins = images(profile)
    repl, uart = interfaces(list_ports.comports())
    print(operation, repl, uart, flush=True)
    with serial.Serial(repl, 115200, timeout=0.2, write_timeout=2) as control:
        time.sleep(0.4)
        control.timeout = 1
        original = snapshot(control)
        source = "original = " + repr(original) + "\noperation = " + repr(operation) + "\n"
        source += Path(__file__).with_name("restart_matrix.py").read_text(encoding="ascii")
        with serial.Serial(uart, 115200, timeout=0.2) as port:
            time.sleep(0.85)
            control.timeout = 0.2
            session(control, port, source.encode("ascii"), operation, bins)


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("operation", choices=["verify", "flash", "run"])
    parser.add_argument("--profile", choices=["esp32c3", "esp32c3-v5"], default="esp32c3")
    args = parser.parse_args()
    run(args.operation, args.profile)
