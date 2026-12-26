import os
import sys
import json
import time
import socket
import colorsys
import threading
from concurrent.futures import ThreadPoolExecutor, as_completed
from typing import Dict, List, Optional, Callable
import requests

try:
    from zeroconf import Zeroconf, ServiceBrowser
except ImportError:
    Zeroconf = None
    ServiceBrowser = None


# Built-in Showcase.h patterns (name -> Ember DSL code)
EMBER_PATTERNS: Dict[str, str] = {
    "White Light": "hsv(0, 0, 1);",
    "Shifting Rainbow": "h = i/n + time(8);\nhsv(h, 1, 1);",
    "Breathing Aurora": "h = perlin1D(i*0.05 + t*0.1)*0.4 + 0.5;\nb = wave(time(6));\nhsv(h, 1, b*0.9 + 0.1);",
    "Fire Lick": "y = i/n;\nflame = perlin2D(y*3, t*1.4);\nh = 0.05 - flame*0.05;\nv = clamp(flame*1.5 - y*0.4, 0, 1);\nhsv(h, 1, v);",
    "Ocean Swell": "x = i/n;\nswell = perlin2D(x*2, t*0.4);\nh = 0.5 + swell*0.1;\ns = 1 - swell*0.3;\nv = wave(x + t*0.1);\nhsv(h, s, v);",
    "Comet Trail": "head = time(4)*n;\nd = abs(i - head);\nd = min(d, abs(i - head - n));\nv = clamp(1 - d/8, 0, 1);\nv = v*v;\nhsv(0.6, 0.4, v);",
    "KITT Scanner": "pos = (triangle(time(3)))*n;\nd = abs(i - pos);\nv = clamp(1 - d/4, 0, 1);\nhsv(0, 1, v*v);",
    "Sparkle Snow": "phase = hash(i)*10;\nblink = wave(t*1.5 + phase);\nblink = pow(blink, 6);\nhsv(0.6, 0.2, blink);",
    "Plasma Field": "x = i/n;\np = perlin2D(x*4 + t*0.3, t*0.2);\nh = p + time(20);\nhsv(h, 1, 1);",
    "Square Pulse": "bar = square(i*0.1 + time(2), 0.4);\nhsv(time(15), 1, bar);",
    "Triangle Chase": "x = i/n;\nb = triangle(x*3 + time(4));\nhsv(x + time(10), 1, b);",
    "Lava Lamp": "x = i/n;\nblob = perlin2D(x*2.5, t*0.5);\nblob = smoothstep(0.45, 0.6, blob);\nh = mix(0.02, 0.12, blob);\nhsv(h, 1, blob*0.9 + 0.1);",
    "Heartbeat": "p = frac(time(1.2));\nbeat = pow(wave(p*2), 8) + pow(wave(p*2 + 0.3), 8)*0.7;\nhsv(0, 1, clamp(beat, 0, 1));",
    "Cylon Rainbow": "pos = triangle(time(5))*n;\nd = abs(i - pos);\nv = clamp(1 - d/6, 0, 1);\nhsv(i/n + time(8), 1, v);",
    "Twinkle Forest": "phase = hash(i)*7;\nbrt = pow(wave(t*0.8 + phase), 4);\nh = 0.33 + hash(i+1)*0.06;\nif (hash(i+5) > 0.92) h = 0.07;\nhsv(h, 0.9, brt);",
    "Stripes": "stripe = floor(frac(i/n + time(8))*4);\nhsv(stripe*0.25, 1, 1);",
    "Bouncing Dot": "pos = triangle(time(2))*(n-1);\nv = i==floor(pos+0.5) ? 1 : 0;\nhsv(0.83, 1, v);",
    "Perlin Painter": "h = perlin2D(i*0.04, t*0.15);\ns = 0.6 + perlin1D(i*0.1 + 100)*0.4;\nhsv(h, s, 1);",
    "Strobe": "flash = square(time(0.2), 0.15);\nhsv(time(6), 1, flash);",
    "Pendulum": "s = wave(time(3));\npos = s*(n-1);\nd = abs(i - pos);\nv = clamp(1 - d/3, 0, 1);\nhsv(0.55, 1, v*v);",
    "Galaxy": "star = pow(wave(t*0.7 + hash(i)*9), 8);\ndust = perlin2D(i*0.1, t*0.2)*0.3;\nh = 0.72 + dust*0.1;\nv = star + dust*0.4;\nhsv(h, 1 - star*0.3, v);",
    "Frequency Rainbow": "b = floor(i / n * 8);\nlev = band(b);\nhsv(b/8 * 0.83, 1, lev);",
    "Spectrum Bars": "b = floor(i / n * 8);\nthresh = (i/n - floor(i/n*8)/8) * 8;\nlev = band(b);\nh = b/8 * 0.83;\non = lev > thresh ? 1 : 0;\nhsv(h, 1, on * lev);",
    "VU Meter": "level = vu();\nx = i/n;\nlit = x < level ? 1 : 0;\nh = (1 - x) * 0.33;\nhsv(h, 1, lit);",
    "Beat Pulse": "b = beat();\nhsv(time(20), 1, b);",
    "Bass Bloom": "h = perlin1D(i*0.05 + t*0.2);\nv = bass()*1.3 + 0.05;\nhsv(h, 1, clamp(v, 0, 1));",
    "Pitch Painter": "p = pitch();\nd = abs(i/n - p);\nv = clamp(1 - d*4, 0, 1) * (vu() + 0.1);\nhsv(p * 0.83, 1, v);",
    "Treble Sparkle": "phase = hash(i)*7;\nflicker = wave(t*4 + phase);\nlevel = treble();\nv = pow(flicker, 8) * level * 4;\nhsv(0.7 + hash(i)*0.15, 0.3, clamp(v, 0, 1));",
    "Equalizer": "x = i/n;\nbIdx = x * 7;\nb1 = floor(bIdx);\nb2 = b1 + 1;\nfrac = bIdx - b1;\nlev = mix(band(b1), band(b2), frac);\nhsv(x * 0.83, 1, lev);",
    "Tile Bloom": "x = frac(i/8)*8 - 3.5;\ny = floor(frac(i/64)*8) - 3.5;\nr = (x*x+y*y)/32;\nhsv(0.78+r*0.22, 0.76, 0.1+0.7*wave(r-time(6)));",
    "Polar Silk": "x = abs(frac(i/8)*8 - 3.5);\ny = floor(frac(i/64)*8)/8;\na = wave(y + 0.24*wave(x/5 + time(9)) - time(7));\nhsv(0.44+0.2*a, 0.84, 0.09+0.62*a*a);",
    "Solar Weave": "x=frac(i/8); y=floor(frac(i/64)*8)/8; r=sqrt((x-0.4375)*(x-0.4375)+(y-0.4375)*(y-0.4375)); hsv(0.06+x*0.1,1,wave(x+t*0.12)*wave(y-t*0.14));",
    "Prism Steps": "x=frac(i/8); y=floor(frac(i/64)*8)/8; r=sqrt((x-0.4375)*(x-0.4375)+(y-0.4375)*(y-0.4375)); hsv(floor((x+y)*4+t*1.5)/8,1,0.7);",
    "Moon Pool": "x=frac(i/8); y=floor(frac(i/64)*8)/8; r=sqrt((x-0.4375)*(x-0.4375)+(y-0.4375)*(y-0.4375)); hsv(0.6+r*0.15,1,wave(r*2-t*0.24));",
    "Lanterns": "x=frac(i/8); y=floor(frac(i/64)*8)/8; r=sqrt((x-0.4375)*(x-0.4375)+(y-0.4375)*(y-0.4375)); hsv(0.07+0.04*wave(y+t*0.1),1,pow(wave(x*2+t*0.16)*wave(y*2),2));",
    "Mint Rain": "x=frac(i/8); y=floor(frac(i/64)*8)/8; r=sqrt((x-0.4375)*(x-0.4375)+(y-0.4375)*(y-0.4375)); hsv(0.42,1,pow(wave(y+x*x*5+t*0.6),5));",
    "Sunset": "x=frac(i/8); y=floor(frac(i/64)*8)/8; r=sqrt((x-0.4375)*(x-0.4375)+(y-0.4375)*(y-0.4375)); hsv(0.86+y*0.24,1,0.45+0.5*wave(y*0.6+t*0.1));",
    "Diamond Drift": "x=frac(i/8); y=floor(frac(i/64)*8)/8; r=sqrt((x-0.4375)*(x-0.4375)+(y-0.4375)*(y-0.4375)); hsv(0.5+t*0.06,1,wave((abs(x-0.5)+abs(y-0.5))*2-t*0.3));",
    "Silk Road": "x=frac(i/8); y=floor(frac(i/64)*8)/8; r=sqrt((x-0.4375)*(x-0.4375)+(y-0.4375)*(y-0.4375)); hsv(x*0.7+t*0.04,1,pow(wave(y+wave(x+t*0.2)*0.4),4));",
    "Spectrum Towers": "x=frac(i/8); y=floor(frac(i/64)*8)/8; r=sqrt((x-0.4375)*(x-0.4375)+(y-0.4375)*(y-0.4375)); hsv(x*0.8,1,clamp((band(x*8)-y)*8,0,1));",
    "Bass Sun": "x=frac(i/8); y=floor(frac(i/64)*8)/8; r=sqrt((x-0.4375)*(x-0.4375)+(y-0.4375)*(y-0.4375)); hsv(0.04+r*0.1,1,clamp(bass()*2-r*2,0,1));",
    "Vocal Veil": "x=frac(i/8); y=floor(frac(i/64)*8)/8; r=sqrt((x-0.4375)*(x-0.4375)+(y-0.4375)*(y-0.4375)); hsv(0.38+y*0.24,1,mid()*wave(x+y+t*0.3));",
    "Crystal Rain": "x=frac(i/8); y=floor(frac(i/64)*8)/8; r=sqrt((x-0.4375)*(x-0.4375)+(y-0.4375)*(y-0.4375)); hsv(0.56+x*0.2,1,treble()*pow(wave(y+x*x*8+t),4));",
    "Beat Diamonds": "x=frac(i/8); y=floor(frac(i/64)*8)/8; r=sqrt((x-0.4375)*(x-0.4375)+(y-0.4375)*(y-0.4375)); hsv(0.87,1,beat()*wave((abs(x-0.5)+abs(y-0.5))*2));",
    "Pitch Beacon": "x=frac(i/8); y=floor(frac(i/64)*8)/8; r=sqrt((x-0.4375)*(x-0.4375)+(y-0.4375)*(y-0.4375)); hsv(pitch()*0.8,1,vu()*clamp(1-abs(x-pitch())*4,0,1));",
    "Stereo Petals": "x=frac(i/8); y=floor(frac(i/64)*8)/8; r=sqrt((x-0.4375)*(x-0.4375)+(y-0.4375)*(y-0.4375)); hsv(0.1+x*0.5,1,band(abs(x-0.5)*14)*wave(y+t*0.2));",
    "Level Tide": "x=frac(i/8); y=floor(frac(i/64)*8)/8; r=sqrt((x-0.4375)*(x-0.4375)+(y-0.4375)*(y-0.4375)); hsv(0.32-y*0.32,1,clamp((vu()-y+0.05*wave(x+t))*8,0,1));",
    "Octave Orbit": "x=frac(i/8); y=floor(frac(i/64)*8)/8; r=sqrt((x-0.4375)*(x-0.4375)+(y-0.4375)*(y-0.4375)); hsv(r,1,band(r*10)*wave(r*3-t*0.4));",
    "Cymatic Cube": "cymaticCube();",
}

EMBER_PATTERN_NAMES: List[str] = list(EMBER_PATTERNS.keys())


def _get_local_prefixes() -> List[str]:
    prefixes = []
    try:
        s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
        s.connect(("8.8.8.8", 80))
        ip = s.getsockname()[0]
        s.close()
        parts = ip.split(".")
        if len(parts) == 4 and not ip.startswith("127."):
            prefixes.append(".".join(parts[:3]))
    except Exception:
        pass
    try:
        hostname = socket.gethostname()
        for info in socket.getaddrinfo(hostname, None, socket.AF_INET):
            ip = info[4][0]
            if ip.startswith(("192.168.", "10.", "172.")):
                prefix = ".".join(ip.split(".")[:3])
                if prefix not in prefixes:
                    prefixes.append(prefix)
    except Exception:
        pass
    # Also scan peer LAN subnet (e.g. 192.168.1.x) when PC is USB-tethered through a phone
    if "192.168.1" not in prefixes:
        prefixes.append("192.168.1")
    return prefixes


class EmberDevice:
    def __init__(self, ip: str, hostname: str = "ember", name: str = "Ember"):
        self.ip = ip
        self.hostname = hostname
        self.name = name
        self.is_online = True
        self.is_on = True
        self.brightness = 100
        self.saved_brightness = 100
        self.active_pattern = "White Light"
        self.patterns: List[str] = list(EMBER_PATTERN_NAMES)
        self.color_rgb = (255, 255, 255)
        self.count = 0
        self.power_cap = True
        self.max_bright_pct = 100
        self.brownouts = 0
        self.reset_reason = ""
        self.last_seen = time.time()


class EmberManager:
    def __init__(self, on_devices_changed: Optional[Callable[[], None]] = None):
        self.devices: Dict[str, EmberDevice] = {}
        self.on_devices_changed = on_devices_changed
        self._lock = threading.Lock()
        self._stop_event = threading.Event()
        self._scanning = False
        self._zc = None
        self._browser = None

        self.cache_file = os.path.join(
            os.path.dirname(sys.executable) if getattr(sys, "frozen", False) else os.path.dirname(__file__),
            "ember_cache.json"
        )
        self._load_cache()

    def _load_cache(self):
        if os.path.exists(self.cache_file):
            try:
                with open(self.cache_file, "r", encoding="utf-8") as f:
                    cached = json.load(f)
                    for ip, info in cached.items():
                        self.devices[ip] = EmberDevice(
                            ip=ip,
                            hostname=info.get("hostname", "ember"),
                            name=info.get("name", f"Ember ({ip})")
                        )
            except Exception as e:
                print(f"[Ember Cache Load Error] {e}")

    def _save_cache(self):
        try:
            with self._lock:
                cached = {
                    ip: {"hostname": dev.hostname, "name": dev.name}
                    for ip, dev in self.devices.items()
                }
            with open(self.cache_file, "w", encoding="utf-8") as f:
                json.dump(cached, f, indent=2)
        except Exception as e:
            print(f"[Ember Cache Save Error] {e}")

    def _probe_ip(self, ip: str, timeout: float = 0.6) -> Optional[dict]:
        try:
            r = requests.get(f"http://{ip}/api/discover", timeout=timeout)
            if r.status_code == 200:
                data = r.json()
                if data.get("device") == "ember":
                    return data
        except Exception:
            pass
        return None

    def _apply_discovery(self, ip: str, data: dict) -> bool:
        hostname = data.get("hostname") or "ember"
        display_name = hostname.replace("-", " ").title()
        changed = False
        with self._lock:
            dev = self.devices.get(ip)
            if not dev:
                dev = EmberDevice(ip=ip, hostname=hostname, name=display_name)
                self.devices[ip] = dev
                changed = True
            else:
                if dev.hostname != hostname or dev.name != display_name:
                    dev.hostname = hostname
                    dev.name = display_name
                    changed = True
            dev.is_online = True
            dev.last_seen = time.time()
            if "count" in data:
                dev.count = int(data.get("count") or 0)
            if "powerCap" in data:
                dev.power_cap = bool(data.get("powerCap"))
            if "maxBrightPct" in data:
                dev.max_bright_pct = max(0, min(100, int(data.get("maxBrightPct", 100))))
            if "brownouts" in data:
                dev.brownouts = int(data.get("brownouts") or 0)
            if "resetReason" in data:
                dev.reset_reason = str(data.get("resetReason") or "")
            if "bright" in data:
                bri_255 = int(data.get("bright", 255))
                pct = max(0, min(100, round((bri_255 / 255.0) * 100)))
                dev.brightness = pct
                dev.is_on = pct > 0
                if pct > 0:
                    dev.saved_brightness = pct
            if data.get("name"):
                dev.active_pattern = str(data["name"])
        if changed:
            self._save_cache()
        return changed

    def start_discovery(self):
        self._stop_event.clear()

        if Zeroconf and not self._zc:
            try:
                self._zc = Zeroconf()

                class EmberListener:
                    def __init__(self, mgr):
                        self.mgr = mgr

                    def add_service(self, zc, type_, name):
                        if "ember" not in name.lower():
                            return
                        info = zc.get_service_info(type_, name, timeout=1500)
                        if info and info.addresses:
                            ip = socket.inet_ntoa(info.addresses[0])
                            threading.Thread(
                                target=self._verify_and_add, args=(ip,), daemon=True
                            ).start()

                    def _verify_and_add(self, ip):
                        data = self.mgr._probe_ip(ip, timeout=1.5)
                        if data:
                            self.mgr._apply_discovery(ip, data)
                            if self.mgr.on_devices_changed:
                                self.mgr.on_devices_changed()

                    def update_service(self, zc, type_, name):
                        pass

                    def remove_service(self, zc, type_, name):
                        pass

                self._browser = ServiceBrowser(
                    self._zc, "_http._tcp.local.", EmberListener(self)
                )
            except Exception as e:
                print(f"[Ember Zeroconf Error] {e}")

        threading.Thread(target=self.refresh_all_devices, daemon=True).start()

    def stop_discovery(self):
        self._stop_event.set()
        if self._zc:
            try:
                self._zc.close()
            except Exception:
                pass
            self._zc = None

    def scan_local_network(self, timeout: float = 0.45, max_workers: int = 48) -> List[str]:
        if self._scanning:
            return []
        self._scanning = True
        found: List[str] = []
        changed = False
        try:
            prefixes = _get_local_prefixes()
            targets = [f"{p}.{host}" for p in prefixes for host in range(1, 255)]
            if not targets:
                return found

            with ThreadPoolExecutor(max_workers=max_workers) as pool:
                future_map = {
                    pool.submit(self._probe_ip, ip, timeout): ip
                    for ip in targets
                }
                for fut in as_completed(future_map):
                    if self._stop_event.is_set():
                        break
                    ip = future_map[fut]
                    data = fut.result()
                    if data:
                        found.append(ip)
                        if self._apply_discovery(ip, data):
                            changed = True
            if changed and self.on_devices_changed:
                self.on_devices_changed()
        finally:
            self._scanning = False
        return found

    def refresh_device(self, dev: EmberDevice) -> bool:
        data = self._probe_ip(dev.ip, timeout=1.5)
        if data:
            self._apply_discovery(dev.ip, data)
            # Backfill bright/name on older Ember firmware via /api/active if absent
            if "name" not in data:
                try:
                    r = requests.get(f"http://{dev.ip}/api/active", timeout=1.5)
                    if r.status_code == 200:
                        ad = r.json()
                        if ad.get("name"):
                            dev.active_pattern = str(ad["name"])
                        if "bright" in ad:
                            pct = max(0, min(100, round((int(ad["bright"]) / 255.0) * 100)))
                            dev.brightness = pct
                            dev.is_on = pct > 0
                            if pct > 0:
                                dev.saved_brightness = pct
                except Exception:
                    pass
            return True
        dev.is_online = False
        return False

    def refresh_all_devices(self):
        with self._lock:
            devs = list(self.devices.values())
        for dev in devs:
            self.refresh_device(dev)
        self.scan_local_network()
        if self.on_devices_changed:
            self.on_devices_changed()

    def add_manual_ip(self, ip: str) -> bool:
        ip = ip.strip()
        if not ip:
            return False
        data = self._probe_ip(ip, timeout=2.0)
        if not data:
            return False
        self._apply_discovery(ip, data)
        if self.on_devices_changed:
            self.on_devices_changed()
        return True

    def set_brightness(self, ip: str, pct: int):
        dev = self.devices.get(ip)
        if not dev:
            return
        pct = max(0, min(100, int(pct)))
        dev.brightness = pct
        dev.is_on = pct > 0
        if pct > 0:
            dev.saved_brightness = pct
        bri_255 = round((pct / 100.0) * 255)

        def _send():
            try:
                requests.get(f"http://{ip}/api/set", params={"bright": bri_255}, timeout=2.0)
            except Exception as e:
                print(f"[Ember Brightness Error] {ip}: {e}")

        threading.Thread(target=_send, daemon=True).start()

    def set_power(self, ip: str, on: bool):
        dev = self.devices.get(ip)
        if not dev:
            return
        if on:
            target = dev.saved_brightness if dev.saved_brightness > 0 else 100
            self.set_brightness(ip, target)
        else:
            if dev.brightness > 0:
                dev.saved_brightness = dev.brightness
            self.set_brightness(ip, 0)

    def set_pattern(self, ip: str, pattern_name: str):
        dev = self.devices.get(ip)
        code = EMBER_PATTERNS.get(pattern_name)
        if not dev or not code:
            return
        dev.active_pattern = pattern_name
        dev.is_on = True
        if dev.brightness == 0:
            self.set_brightness(ip, dev.saved_brightness or 100)

        def _send():
            try:
                requests.post(
                    f"http://{ip}/api/live",
                    data={"name": pattern_name, "code": code},
                    timeout=2.5
                )
            except Exception as e:
                print(f"[Ember Pattern Error] {ip}: {e}")

        threading.Thread(target=_send, daemon=True).start()

    def set_white(self, ip: str, pct: Optional[int] = None):
        dev = self.devices.get(ip)
        if not dev:
            return
        if pct is not None:
            self.set_brightness(ip, pct)
        self.set_pattern(ip, "White Light")

    def set_pixel_count(self, ip: str, count: int):
        dev = self.devices.get(ip)
        if not dev:
            return
        count = max(1, min(1200, int(count)))
        dev.count = count

        def _send():
            try:
                requests.get(f"http://{ip}/api/set", params={"count": count}, timeout=2.0)
            except Exception as e:
                print(f"[Ember Count Error] {ip}: {e}")

        threading.Thread(target=_send, daemon=True).start()

    def set_power_cap(self, ip: str, enabled: bool):
        dev = self.devices.get(ip)
        if not dev:
            return
        dev.power_cap = bool(enabled)

        def _send():
            try:
                requests.get(
                    f"http://{ip}/api/set",
                    params={"powerCap": 1 if dev.power_cap else 0},
                    timeout=2.0
                )
            except Exception as e:
                print(f"[Ember PowerCap Error] {ip}: {e}")

        threading.Thread(target=_send, daemon=True).start()

    def reset_power_limit(self, ip: str):
        dev = self.devices.get(ip)
        if not dev:
            return
        dev.max_bright_pct = 100
        dev.brownouts = 0

        def _send():
            try:
                requests.get(f"http://{ip}/api/set", params={"resetPower": 1}, timeout=2.0)
            except Exception as e:
                print(f"[Ember ResetPower Error] {ip}: {e}")

        threading.Thread(target=_send, daemon=True).start()

    def set_color(self, ip: str, r: int, g: int, b: int):
        dev = self.devices.get(ip)
        if not dev:
            return
        dev.color_rgb = (r, g, b)
        h, s, v = colorsys.rgb_to_hsv(r / 255.0, g / 255.0, b / 255.0)
        if s < 0.02 and v > 0.9:
            self.set_pattern(ip, "White Light")
            return
        dev.active_pattern = "Solid Color"
        dev.is_on = True
        if dev.brightness == 0:
            self.set_brightness(ip, dev.saved_brightness or 100)
        code = f"hsv({h:.4f}, {s:.4f}, {v:.4f});"

        def _send():
            try:
                requests.post(
                    f"http://{ip}/api/live",
                    data={"name": "Solid Color", "code": code},
                    timeout=2.5
                )
            except Exception as e:
                print(f"[Ember Color Error] {ip}: {e}")

        threading.Thread(target=_send, daemon=True).start()
