"""Stage only source and resolved library dependencies, never product settings."""
from pathlib import Path
import shutil
import tempfile
import argparse

parser = argparse.ArgumentParser()
mode = parser.add_mutually_exclusive_group()
mode.add_argument('--locks', action='store_true')
mode.add_argument('--ota', action='store_true')
mode.add_argument('--clean', action='store_true')
args = parser.parse_args()

here = Path(__file__).resolve().parent
root = here.parents[2]
firmware = root / 'PlatformIO/03_Visuals_Art/Ember/firmware'
cache = here / '.pio'
cache.mkdir(exist_ok=True)
stage = Path(tempfile.mkdtemp(dir=cache))
src = stage / 'src'
shutil.copytree(firmware / 'src', src)
shutil.copytree(firmware / '.pio/libdeps/esp32c3', stage / '.pio/libdeps/esp32c3')
shutil.copytree(here / 'data', stage / 'data')
ini = (firmware / 'platformio.ini').read_text(encoding='utf8').split('[env:audio]')[0]
ini = ini.replace('../../../00_SharedCode', (root / 'PlatformIO/00_SharedCode').as_posix())
ini = ini.replace('extra_scripts = pre:sync_webui.py', '')
(stage / 'platformio.ini').write_text(ini, encoding='utf8')


def inject(name, match, replacement):
    file = src / name
    text = file.read_text(encoding='utf8')
    if text.count(match) != 1:
        raise RuntimeError('Recheck instrumented build at ' + name)
    file.write_text(text.replace(match, replacement), encoding='utf8')


if args.ota:
    shutil.copy(here / 'OtaTrial.h', src)
    inject('main.cpp', '#include "WebPortal.h"', '''static String trialPath;
#include "WebPortal.h"''')
    for method in ('HTTP_GET', 'HTTP_POST'):
        inject('portal/OtaRoutes.h', 'server.on("/update", ' + method,
               'server.on(trialPath.c_str(), ' + method)
    inject('main.cpp', 'void loop() {', '#include "OtaTrial.h"\nvoid loop() {')
    inject('main.cpp', '    emberReboot::service();', '    otaTrial();\n    emberReboot::service();')
    (cache / 'ota.txt').write_text(stage.name, encoding='ascii')
    print(stage)
    raise SystemExit(0)

if args.clean:
    (cache / 'clean.txt').write_text(stage.name, encoding='ascii')
    print(stage)
    raise SystemExit(0)

if args.locks:
    shutil.copy(here / 'Lock.h', src)
    inject('main.cpp', 'void loop() {', '#include "Lock.h"\nvoid loop() {')
    inject('main.cpp', '    emberReboot::service();', '    lockTrial();\n    emberReboot::service();')
    (cache / 'locks.txt').write_text(stage.name, encoding='ascii')
    print(stage)
    raise SystemExit(0)

shutil.copy(here / 'Trial.h', src)
inject('main.cpp', '#include "Renderer.h"', '''static std::atomic<bool> freezeRenderer{false};
#include "Renderer.h"''')
inject('Renderer.h', '    for (;;) {\n        if (g_otaInProgress)', '''    for (;;) {
        while (freezeRenderer.load()) {
            delay(100);
        }
        if (g_otaInProgress)''')
inject('main.cpp', '#include "Reboot.h"', '''#include <esp_timer.h>
#include <C3BootReport.h>
static uint64_t ageMs = 0;
static int64_t trialTime() {
    return ageMs ? int64_t(ageMs * 1000) : esp_timer_get_time();
}
#define esp_timer_get_time trialTime
#include <Rejuvenation.h>
#undef esp_timer_get_time
#include "Reboot.h"''')
inject('main.cpp', 'void loop() {', '#include "Trial.h"\nvoid loop() {')
inject('main.cpp', '    emberReboot::service();', '''    trial::poll();
    emberReboot::service();''')
(cache / 'stage.txt').write_text(stage.name, encoding='ascii')
print(stage)
