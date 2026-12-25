#!/usr/bin/env python3
"""Bedient die App in einem laufenden Emulator über adb. Aufruf: geraetetest.py ALT.apk NEU.apk BILDER"""
import hashlib
import json
import re
import subprocess
import sys
import threading
import time
import xml.etree.ElementTree as ET
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

OLD, NEW, SHOTS = Path(sys.argv[1]), Path(sys.argv[2]), Path(sys.argv[3])
PKG = "io.github.labushuya.schlummr"
SHOTS.mkdir(exist_ok=True)
count = 0


def adb(*args, check=True, binary=False, timeout=120):
    r = subprocess.run(["adb", *args], capture_output=True, timeout=timeout)
    if check and r.returncode:
        raise RuntimeError(f"adb {' '.join(args)}: {r.stderr.decode()} {r.stdout.decode()}")
    return r.stdout if binary else r.stdout.decode("utf-8", "replace")


def sh(cmd, **kw):
    return adb("shell", cmd, **kw)


def shot(name):
    global count
    count += 1
    (SHOTS / f"{count:02d}-{name}.png").write_bytes(adb("exec-out", "screencap", "-p", binary=True))


def nodes():
    for _ in range(4):
        sh("rm -f /sdcard/ui.xml", check=False)
        sh("uiautomator dump /sdcard/ui.xml", check=False)
        raw = adb("exec-out", "cat", "/sdcard/ui.xml", check=False)
        try:
            return list(ET.fromstring(raw).iter("node"))
        except ET.ParseError:
            time.sleep(1)
    return []


def label(n):
    return (n.get("text") or n.get("content-desc") or "").strip()


def find(pattern, wait=25):
    end = time.time() + wait
    while True:
        seen = nodes()
        hits = [n for n in seen if re.search(pattern, label(n))]
        if hits:
            # Das kleinste Element ist die Taste selbst, nicht ihr Behälter
            def area(n):
                a, b, c, d = map(int, re.findall(r"-?\d+", n.get("bounds")))
                return (c - a) * (d - b) or 10**9
            return min(hits, key=area)
        if time.time() > end:
            shot("nicht-gefunden")
            raise AssertionError(f"„{pattern}“ nicht gefunden. Sichtbar: {[label(n) for n in seen if label(n)][:60]}")
        time.sleep(1)


def tap(pattern, wait=25):
    n = find(pattern, wait)
    a, b, c, d = map(int, re.findall(r"-?\d+", n.get("bounds")))
    sh(f"input tap {(a + c) // 2} {(b + d) // 2}")
    time.sleep(1.2)


def until(what, fn, wait=30):
    end = time.time() + wait
    while time.time() < end:
        if fn():
            return
        time.sleep(1)
    shot("abbruch")
    raise AssertionError(what)


def notes():
    return sh("dumpsys notification --noredact")


def press_action(action, kind):
    """Löst eine Taste der laufenden Benachrichtigung aus. Eine laufende Stoppuhr hält uiautomator ab, daher direkt über den Empfänger."""
    rec = sh(f"sqlite3 /data/data/{PKG}/databases/schlummr.db \"select id from rec where json like '%\\\"type\\\":\\\"{kind}\\\"%' order by updated desc limit 1\"").strip()
    assert re.fullmatch(r"[0-9a-f]{24}", rec), f"Kein Eintrag vom Typ {kind}: {rec!r}"
    sh(f"am broadcast -n {PKG}/.ActionReceiver -a {PKG}.{action} --es id {rec}")
    time.sleep(1.5)


def launch():
    sh(f"am start -W -n {PKG}/.MainActivity")
    time.sleep(3)


release = {"digest": "sha256:" + "0" * 64}


class Mock(BaseHTTPRequestHandler):
    """Antwortet wie die GitHub-Schnittstelle für das neueste Release."""

    def log_message(self, *a):
        pass

    def do_GET(self):
        if self.path == "/latest":
            body = json.dumps({"tag_name": "v0.9.0", "body": "- Test-Update", "assets": [{
                "name": "schlummr-v0.9.0.apk", "size": NEW.stat().st_size, "digest": release["digest"],
                "browser_download_url": "http://10.0.2.2:9100/neu.apk"}]}).encode()
        else:
            body = NEW.read_bytes()
        self.send_response(200)
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)


def diagnose():
    """Beim Scheitern alles Nützliche ins Protokoll, Bilder allein helfen dort nicht."""
    print("--- Vordergrund:", sh("dumpsys activity activities | grep -m3 -E 'ResumedActivity|mFocusedApp'", check=False).strip())
    print("--- Elemente:", [(n.get("class", "").split(".")[-1], label(n)) for n in nodes()][:80])
    events = adb("logcat", "-b", "events", "-d", check=False, timeout=60).splitlines()
    print("--- Ereignisse:")
    print("\n".join([l for l in events if PKG in l and re.search(r"wm_on_(create|destroy)|wm_relaunch|am_proc_(died|start)|am_kill|am_crash|configuration", l)][-25:]))
    log = adb("logcat", "-d", check=False, timeout=60).splitlines()
    print("--- Log:")
    print("\n".join([l for l in log if re.search(r"FATAL|chromium|schlummr|died|crash|lowmemory|lmkd|onBackPressed|WindowOnBack", l) and not re.search(r"ApkAssets|AppsFilter|nativeloader", l)][-70:]))


def step(name):
    print("•", name, flush=True)


def fail(kind, value, trace):
    sys.__excepthook__(kind, value, trace)
    try:
        diagnose()
    except Exception as e:  # noqa: BLE001
        print("Diagnose nicht möglich:", e)


sys.excepthook = fail
threading.Thread(target=ThreadingHTTPServer(("0.0.0.0", 9100), Mock).serve_forever, daemon=True).start()

step("Emulator startet")
adb("wait-for-device", timeout=240)
until("Emulator fährt nicht hoch", lambda: sh("getprop sys.boot_completed", check=False).strip() == "1", 600)
api = int(sh("getprop ro.build.version.sdk"))
adb("root", check=False)
time.sleep(4)
adb("wait-for-device")
for s in ("window_animation_scale", "transition_animation_scale", "animator_duration_scale"):
    sh(f"settings put global {s} 0")
sh("settings put global auto_time 0")
sh("cmd alarm set-timezone Europe/Berlin" if api >= 31 else "setprop persist.sys.timezone Europe/Berlin", check=False)
sh("date 122612002026.00", check=False)
sh("input keyevent 82")
sh("logcat -c")
print("  API", api, sh("date").strip())

# In frischen Emulatoren erneuern sich die Google-Dienste nach gut anderthalb Minuten selbst.
# Android beendet dabei jede App mit WebView („depends on provider com.google.android.gms“).
step("Warten, bis die Google-Dienste zur Ruhe kommen")
time.sleep(120)

step("Installieren und einrichten")
adb("install", "-r", str(OLD))
if api >= 33:
    sh(f"pm grant {PKG} android.permission.POST_NOTIFICATIONS")
launch()
find("Schlaf, Trinken und", 90)
shot("willkommen")
field = next(n for n in nodes() if n.get("class") == "android.widget.EditText")
a, b, c, d = map(int, re.findall(r"\d+", field.get("bounds")))
sh(f"input tap {(a + c) // 2} {(b + d) // 2}")
time.sleep(1.5)
sh("input text Mila")
time.sleep(1)
shot("tastatur")
sh("input keyevent 111")
time.sleep(1)
if not any(re.search("Los geht", label(n)) for n in nodes()):
    sh("input swipe 500 1500 500 500 300")
tap("Los geht")
find("Seit wann ist Mila wach")
tap("^30 min$")
find("wach seit")
shot("start")

step("Schlaf starten, Benachrichtigung prüfen")
tap("^Schläft ein$")
find("schläft seit")
until("Keine laufende Benachrichtigung", lambda: "Mila schläft" in notes())
shot("schlaeft")

step("„Aufgewacht“ in der Benachrichtigung")
assert '"Aufgewacht"' in notes(), "Taste fehlt in der Benachrichtigung"
sh("input keyevent 3")
sh("cmd statusbar expand-notifications")
time.sleep(2)
shot("benachrichtigung")
sh("cmd statusbar collapse")
press_action("STOP_SLEEP", "sleep")
until("Benachrichtigung bleibt stehen", lambda: "Mila schläft" not in notes())
until("Keine Erinnerung geplant", lambda: "reminder.1" in sh("dumpsys alarm"))

step("App zeigt den neuen Stand, auch nach einem Neustart")
launch()
find("wach seit")
shot("wach")
tap("^Klein")
find("Windel klein")
sh(f"am force-stop {PKG}")
launch()
find("Windel klein")
shot("nach-neustart")
tap("^Verlauf$")
shot("verlauf")
sh("input keyevent 4")
find("wach seit")

step("Stilltimer mit Seitenwechsel aus der Benachrichtigung")
tap("^Stillen")
tap("^Links")
until("Stilltimer fehlt", lambda: "Mila trinkt" in notes())
shot("stillen")
assert '"Seite wechseln"' in notes() and '"Fertig"' in notes(), "Tasten fehlen in der Benachrichtigung"
press_action("SWITCH_SIDE", "breast")
until("Seitenwechsel kommt nicht an", lambda: "Rechts" in notes())
press_action("FINISH_FEED", "breast")
until("Stilltimer bleibt stehen", lambda: "Mila trinkt" not in notes())
sh("input keyevent 4")
find("Gestillt")

step("Zurück-Taste schließt Blätter und Bereiche, erst dann die App")
for i in range(6):
    tap("^Flasche")
    find("ml eintragen")
    sh("input keyevent 4")
    until(f"Zurück verlässt die App statt das Blatt zu schließen (Durchgang {i + 1})", lambda: not any("ml eintragen" in label(n) for n in nodes()), 10)
    assert PKG in sh("dumpsys activity activities | grep -m1 -E 'ResumedActivity'"), f"App im Hintergrund, Durchgang {i + 1}"

step("Offene Eingaben überstehen Systemänderungen")
tap("^Brei")
find("Was gab es")
for change in ("cmd uimode night yes", "settings put system font_scale 1.15", "wm density 460", "cmd uimode night no", "settings put system font_scale 1.0", "wm density reset"):
    sh(change)
    time.sleep(1.5)
find("Was gab es", 10)
sh("input keyevent 4")
find("wach seit")

step("Update mit falscher Prüfsumme wird abgelehnt")
find("Version 0.9.0 ist da")
sh(f"appops set {PKG} REQUEST_INSTALL_PACKAGES allow")
tap("^Aktualisieren$")
find("beschädigt und wurde verworfen", 60)
shot("update-abgelehnt")
assert "versionName=0.1.5" in sh(f"dumpsys package {PKG}")

step("Echtes Update aus der App heraus")
release["digest"] = "sha256:" + hashlib.sha256(NEW.read_bytes()).hexdigest()
tap("^Einstellungen")
sh("input swipe 500 1800 500 200 200")
sh("input swipe 500 1800 500 200 200")
sh("input swipe 500 1800 500 200 200")
time.sleep(1)
shot("version")
sh(f"am force-stop {PKG}")
launch()
tap("^Aktualisieren$")
time.sleep(6)
shot("update-rueckfrage")
if "versionName=0.9.0" not in sh(f"dumpsys package {PKG}"):
    tap("(?i)^(update|install|aktualisieren|installieren)$", 40)
until("Update nicht installiert", lambda: "versionName=0.9.0" in sh(f"dumpsys package {PKG}"), 90)
until("Hinweis nach dem Update fehlt", lambda: "0.9.0 ist installiert" in notes(), 40)
sh("cmd statusbar expand-notifications")
time.sleep(2)
shot("update-hinweis")
sh("cmd statusbar collapse")
launch()
find("^Neu in Version 0.9.0")
shot("neu-in-version")
tap("^Alles klar$")
find("wach seit")
find("Windel klein|Gestillt")
shot("nach-update")

step("Keine Abstürze")
log = adb("logcat", "-d", timeout=60)
(SHOTS / "logcat.txt").write_text(log)
# Nur Abstürze der App zählen, uiautomator stolpert gelegentlich selbst. Fehler in der Oberfläche meldet chromium.
crashes = [l for l in log.splitlines() if re.search(rf"AndroidRuntime: Process: {PKG}|ANR in {PKG}|chromium.*Uncaught|Renderer process .*(crash|gone)", l)]
assert not crashes, "\n".join(crashes[:20])
print("Alles in Ordnung")
