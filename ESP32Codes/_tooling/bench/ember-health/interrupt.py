"""SuperMini C3 bench only. Interrupt real Ember multipart uploads on a private LAN."""
import argparse
import hashlib
import ipaddress
import os
from pathlib import Path
import secrets
import select
import socket
import subprocess
import time
import serial
from serial.tools.list_ports import comports


def require(ok, why):
    if not ok:
        raise SystemExit(why)


def image(name):
    cache = Path(__file__).parent / ".pio"
    stage = cache / (cache / (name + ".txt")).read_text().strip()
    data = (stage / ".pio/build/esp32c3/firmware.bin").read_bytes()
    require(data[32:36] == bytes.fromhex("3254cdab"), "Missing image descriptor")
    return data, data[176:208].hex()


def open_usb(port):
    require(any(p.device == port and (p.vid, p.pid) == (0x303a, 0x1001) for p in comports()), "Wrong USB port")
    return serial.Serial(port, 115200, timeout=1, write_timeout=3)


def wait(usb, tag, seconds=15, check=lambda fields: True):
    end = time.monotonic() + seconds
    last = 0
    while time.monotonic() < end:
        line = usb.readline().decode("ascii", "ignore").strip()
        if line == "@NO_LAN" or "panic'ed" in line or "Ember runtime stalled" in line:
            raise SystemExit("Network unavailable or unexpected panic")
        if line.startswith(tag + " "):
            fields = line.split()
            if check(fields):
                return fields
            if tag == "@SLOT" and time.monotonic() - last > 5:
                print("waiting", line, flush=True)
                last = time.monotonic()
    raise SystemExit("Missing " + tag + " evidence")


def boot(usb, expected, after=0):
    first = wait(usb, "@C3BOOT", 20)
    require(len(first) == 9 and first[3] == expected and first[8] == "ok", "Wrong boot identity")
    second = wait(usb, "@C3BOOT", 41, lambda p: int(p[6]) >= after)
    require(second[3:6] == first[3:6] and second[8:] == ["ok"] and int(second[7]) > int(first[7]),
            "Unstable boot or no frame progress")
    return second[4]


def slot(usb, active, minimum=0):
    row = wait(usb, "@SLOT", 100 if minimum else 18, lambda f: len(f) == 8 and f[3:6] == ["1", active, active]
               and int(f[6]) >= minimum)
    require(row[1:3] == ["app0", "app0"], "Running or selected slot changed")
    return int(row[6]), int(row[7])


def prefix(usb, data, count):
    usb.write(("PREFIX %d\n" % count).encode())
    fields = wait(usb, "@PREFIX")
    require(fields[1:4] == ["app1", str(count), "255"], "Expected an unbootable inactive slot")
    require(fields[4] == hashlib.sha256(data[16:count]).hexdigest(), "Flash prefix mismatch")


def connect(usb):
    token = secrets.token_hex(16)
    config = ["WIFI-TRIAL", os.environ["BENCH_SSID"], os.environ["BENCH_PASS"], token]
    require(all("\n" not in field and "\r" not in field for field in config), "Invalid configuration")
    usb.write(("\n".join(config) + "\n").encode())
    ip = ipaddress.IPv4Address(wait(usb, "@ADDRESS", 25)[1])
    require(ip.is_private and not ip.is_loopback and not ip.is_link_local, "Expected private LAN")
    return str(ip), token


def send(target, data, count, pause_usb=None):
    ip, token = target
    head = (b'--emberbench\r\nContent-Disposition: form-data; name="update"; filename="ember.bin"\r\n'
            b'Content-Type: application/octet-stream\r\n\r\n')
    tail = b'\r\n--emberbench--\r\n'
    size = len(head) + len(data) + len(tail)
    request = (f"POST /{token} HTTP/1.1\r\nHost: {ip}\r\nConnection: close\r\n"
               f"Content-Type: multipart/form-data; boundary=emberbench\r\nContent-Length: {size}\r\n\r\n")
    sock = socket.create_connection((ip, 80), timeout=15)
    sock.settimeout(75)
    offset = 0
    sock.sendall(request.encode() + head)
    if pause_usb is not None:
        offset = 32768 + 2048
        sock.sendall(data[:offset])
        slot(pause_usb, "1", 32768)
        time.sleep(5)
        slot(pause_usb, "1", 32768)
        print("Resuming after five seconds of silence", flush=True)
    sock.sendall(data[offset:count])
    if count == len(data):
        sock.sendall(tail)
    return sock


def reset(port):
    # Only reset the explicit USB device. Do not erase or program any partition.
    subprocess.run(["esptool", "--chip", "esp32c3", "--port", port, "--before", "usb-reset",
                    "--after", "watchdog-reset", "--no-stub", "read-mac"],
                   check=True, stdout=subprocess.DEVNULL, timeout=20)


def run(port, retry_only):
    _, receiver = image("ota")
    data, candidate = image("clean")
    require(candidate != receiver and b"@PREFIX" not in data and b"@LOCK" not in data, "Unsafe candidate")
    print("Receiver", receiver, "candidate", candidate, len(data), flush=True)
    usb = open_usb(port)
    identity = boot(usb, receiver)
    slot(usb, "0")
    target = connect(usb)
    stops = [("disconnect", 4096), ("reset", len(data)//8192*4096),
             ("reset", (len(data)//4096-1)*4096)]
    for mode, count in ([] if retry_only else stops):
        with send(target, data, count + 2048) as sock:
            total, frames = slot(usb, "1", count)
            require(total == count, "Unexpected write boundary")
            prefix(usb, data, count)
            print(mode, count, "verified in app1", flush=True)
            if mode == "reset":
                usb.close()
                reset(port)
        if mode == "reset":
            usb = open_usb(port)
            fresh = boot(usb, receiver)
            require(fresh != identity, "Missing reset")
            identity = fresh
            slot(usb, "0")
            prefix(usb, data, count)
            print("PASS original boot and inactive prefix after USB reset", flush=True)
            target = connect(usb)
        else:
            _, resumed = slot(usb, "0")
            _, later = slot(usb, "0")
            require(later > resumed >= frames, "No rendering after disconnect")
            prefix(usb, data, count)
            print("PASS disconnect released updater, frames resumed", flush=True)
    with send(target, data, len(data), usb) as sock:
        # Drain native USB while the HTTP transfer is in progress.
        end = time.monotonic() + 120
        last = 0
        while not select.select([sock], [], [], 0)[0]:
            require(time.monotonic() < end, "Timed out waiting for HTTP response")
            line = usb.readline().decode("ascii", "ignore").strip()
            if line.startswith("@SLOT ") and time.monotonic() - last > 4:
                print(line, flush=True)
                last = time.monotonic()
            if line.startswith(("OTA ", "Boot reset_reason=", "E (", "Guru Meditation", "Ember runtime stalled")):
                print(line[:130], flush=True)
        response = sock.recv(1024)
        if b" 200 " not in response.split(b"\r\n")[0]:
            print("HTTP", response.split(b"\r\n")[0][:50], flush=True)
            until = time.monotonic() + 12
            while time.monotonic() < until:
                line = usb.readline().decode("ascii", "ignore").strip()
                if line.startswith(("@SLOT", "@C3BOOT", "OTA ", "Boot reset_reason=", "E (", "Guru Meditation", "Ember runtime stalled", "rst:", "abort", "Brownout", "assert", "Backtrace", "ESP-ROM", "Stack", "Rebooting")):
                    print(line[:140], flush=True)
            raise SystemExit("Update failed")
        print("HTTP 200, awaiting healthy candidate", flush=True)
    new = boot(usb, candidate, 34000)
    require(new != identity, "Missing update restart")
    usb.close()
    reset(port)
    with open_usb(port) as usb:
        require(boot(usb, candidate, 12000) != new, "Missing confirmation restart")
    print("PASS full retry, healthy beyond confirmation interval and same image after reset")


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("port")
    parser.add_argument("--retry-only", action="store_true")
    args = parser.parse_args()
    run(args.port, args.retry_only)
