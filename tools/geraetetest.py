#!/usr/bin/env python3
"""Bedient die App in einem laufenden Emulator über adb. Aufruf: geraetetest.py ALT.apk NEU.apk BILDER"""
import hashlib
import json
import os
import re
import secrets
import socket
import struct
import subprocess
import sys
import threading
import time
import urllib.request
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
        # Auf langsamen Rechnern meldet Android gern, der Startbildschirm reagiere nicht. Mit unserer App hat das nichts zu tun.
        if any("isn't responding" in label(n) and "schlummr" not in label(n) for n in seen):
            wait_button = next((n for n in seen if label(n) == "Wait"), None)
            if wait_button is not None:
                a, b, c, d = map(int, re.findall(r"-?\d+", wait_button.get("bounds")))
                sh(f"input tap {(a + c) // 2} {(b + d) // 2}")
                time.sleep(3)
                end = max(end, time.time() + 20)
                continue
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


def scroll_to(text):
    """Schiebt ein langes Blatt weiter, bis das Element frei in der Mitte liegt, und tippt es an."""
    seen = []
    for _ in range(12):
        seen = [list(map(int, re.findall(r"-?\d+", n.get("bounds")))) for n in nodes() if label(n) == text]
        for a, b, c, d in seen:
            if d - b > 60 and 600 < (b + d) // 2 < 2120:
                sh(f"input tap {(a + c) // 2} {(b + d) // 2}")
                time.sleep(1.2)
                return
        # Langsam ziehen, damit das Blatt nicht weiterrollt
        sh("input swipe 540 1500 540 1000 900")
        time.sleep(1)
    shot("nicht-erreicht")
    raise AssertionError(f"„{text}“ nicht erreicht: {seen}")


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
            body = json.dumps({"tag_name": "v9.9.9", "body": "- Test-Update", "assets": [{
                "name": "schlummr-v9.9.9.apk", "size": NEW.stat().st_size, "digest": release["digest"],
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
    print("\n".join([l for l in log if re.search(r"FATAL|chromium|schlummr|System.err|Exception|died|crash|lowmemory|lmkd|onBackPressed|WindowOnBack", l) and not re.search(r"ApkAssets|AppsFilter|nativeloader", l)][-70:]))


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
# Bis ans Ende der Seite: Mit Update-Karte liegt die Taste sonst unterhalb des sichtbaren Bereichs
for _ in range(2):
    sh("input swipe 500 1500 500 500 300")
    time.sleep(0.8)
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
until("Keine Erinnerung geplant", lambda: "reminder.sleep." in sh("dumpsys alarm"))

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

step("Einladung öffnet die App, verbunden wird erst nach Zustimmung")
TOKEN = secrets.token_hex(16)
server = subprocess.Popen([sys.executable, str(Path(__file__).parent.parent / "sync-server/server.py")], env={**os.environ, "SCHLUMMR_TOKEN": TOKEN, "SCHLUMMR_DB": ":memory:", "SCHLUMMR_PORT": "9201"}, stderr=subprocess.DEVNULL)
reused = []


def sleepy_wifi():
    """Wie ein WLAN im Schlaf: Beendet der Server eine Verbindung, erfährt das Handy nichts davon. Nutzt es sie weiter, reißt sie ab."""
    def forward(phone):
        with phone, socket.create_connection(("127.0.0.1", 9201)) as up:
            closed = threading.Event()

            def back():
                try:
                    while data := up.recv(65536):
                        phone.sendall(data)
                except OSError:
                    pass
                closed.set()
            threading.Thread(target=back, daemon=True).start()
            try:
                while data := phone.recv(65536):
                    if closed.is_set():
                        reused.append(time.time())
                        phone.setsockopt(socket.SOL_SOCKET, socket.SO_LINGER, struct.pack("ii", 1, 0))
                        break
                    up.sendall(data)
            except OSError:
                pass
    while True:
        threading.Thread(target=forward, args=(gate.accept()[0],), daemon=True).start()


gate = socket.create_server(("0.0.0.0", 9200))
threading.Thread(target=sleepy_wifi, daemon=True).start()


def peer(changes=()):
    """Das zweite Handy: schickt Einträge und bekommt alles, was der Server kennt."""
    body = json.dumps({"v": 2, "cursor": 0, "changes": list(changes), "bases": {}, "device": {"id": "zwei", "name": "Mamas Handy", "app": "0.4.0"}}).encode()
    req = urllib.request.Request("http://127.0.0.1:9200/sync", body, {"Authorization": f"Bearer {TOKEN}"})
    with urllib.request.urlopen(req, timeout=10) as res:
        return json.load(res)["changes"]


time.sleep(1)
sh(f"am start -W -a android.intent.action.VIEW -d 'schlummr://verbinden?u=http%3A%2F%2F10.0.2.2%3A9200&t={TOKEN}'")
find("Die Angaben kommen vom anderen Handy")
assert not peer(), "Schon vor der Zustimmung verbunden"
tap("^Verbinden und abgleichen$")
find("Abgeglichen um", 40)
shot("verbunden")
sh("input keyevent 4")
kid = next(x["id"] for x in peer() if x["kind"] == "child")
sealed = sh(f"sqlite3 /data/data/{PKG}/databases/schlummr.db \"select v from kv where k='syncSealed'\"").strip()
assert sealed == "true", f"Der Abgleich läuft nicht verschlüsselt: {sealed!r}"

step("Abgleich bei beendeter App: Schlaf vom anderen Handy erscheint als Timer")
sh("input keyevent 3")
time.sleep(2)
jobs = sh("dumpsys jobscheduler")
planned = re.findall(rf"JOB #\S+/(\d+):[^\n]*{re.escape(PKG)}", jobs)
print("   geplante Aufgaben:", sorted(set(planned)))


def ended():
    """Wie Android bei wenig Speicher: Prozess weg, geplante Aufgaben bleiben (anders als bei force-stop)."""
    sh(f"kill -9 $(pidof {PKG})", check=False)
    time.sleep(1.5)
    return not sh(f"pidof {PKG}", check=False).strip()


until("App läuft noch", ended, 25)
assert "Mila schläft" not in notes()
t = int(sh("date +%s%3N")) - 5 * 60_000
peer([{"id": "f" * 24, "kind": "event", "child": kid, "type": "sleep", "start": t, "end": None, "data": {}, "note": "", "by": "zwei", "updatedAt": t}])
ran = sh(f"cmd jobscheduler run -f {PKG} 1", check=False).strip()
print("  ", ran)
assert "Running job" in ran, f"Keine Hintergrundaufgabe geplant: {[l for l in jobs.splitlines() if PKG in l][:12]}"
until("Der Schlaf vom anderen Handy fehlt", lambda: "Mila schläft" in notes(), 90)
shot("schlaf-vom-anderen-handy")

step("Widget-Tasten tragen ein und gleichen ab, ohne die App zu öffnen")
sh(f"am broadcast -n {PKG}/.ActionReceiver -a {PKG}.WIDGET_WAKE")
until("Schlaf läuft weiter", lambda: "Mila schläft" not in notes(), 30)
until("Ende kommt nicht am Server an", lambda: any(x["id"] == "f" * 24 and x.get("end") for x in peer()), 90)
before = sum(x.get("type") == "diaper" for x in peer())
sh(f"am broadcast -n {PKG}/.ActionReceiver -a {PKG}.WIDGET_DIRTY")
until("Windel kommt nicht am Server an", lambda: sum(x.get("type") == "diaper" for x in peer()) == before + 1, 90)


def clock():
    return sh("date '+%m-%d %H:%M:%S.000'").strip()


def press(what):
    """Drückt im Überblick-Widget die Taste mit dieser Ansage, siehe WidgetGallery.kt"""
    time.sleep(1)
    since = clock()
    sh(f"am start -W -n {PKG}/.WidgetGallery --es klick '{what}'")
    until(f"Taste „{what}“ nicht gedrückt", lambda: f"GEDRÜCKT {what}" in sh(f"logcat -s schlummr-widgets -t '{since}'"), 15)


def mine(kind):
    return [x for x in peer() if x.get("type") == kind and x.get("child") == kid and not x.get("deleted")]


step("Widget: Flasche mit Menge, Stillen mit Seitenwechsel, Zurücknehmen")
press("Flasche eintragen")
press("10 ml mehr")
press("10 ml mehr")
press("Flasche eintragen")
until("Flasche kommt nicht am Server an", lambda: len(mine("bottle")) == 1, 90)
assert mine("bottle")[0]["data"]["ml"] % 10 == 0 and mine("bottle")[0]["data"]["ml"] >= 110, mine("bottle")
press("Stillen starten")
press("Links")
until("Stilltimer fehlt", lambda: "Mila trinkt" in notes(), 20)
time.sleep(13)  # so lange zeigt die Taste „Zurück“
press("Seite wechseln")
press("Stillen beenden")
until("Stilltimer läuft weiter", lambda: "Mila trinkt" not in notes(), 20)
until("Stillen kommt nicht am Server an", lambda: any([s["side"] for s in x["data"]["segments"]] == ["L", "R"] and x["end"] for x in mine("breast")), 90)
count_wet = len(mine("diaper"))
press("Windel klein eintragen")
until("Windel kommt nicht am Server an", lambda: len(mine("diaper")) == count_wet + 1, 60)
press("Windel groß eintragen")
time.sleep(2)
press("Letzten Eintrag rückgängig machen")
until("Zurückgenommene Windel bleibt stehen", lambda: len(mine("diaper")) == count_wet + 1 and any(x.get("type") == "diaper" and x.get("deleted") for x in peer()), 90)

step("Widget mit nur einer Taste trägt ohne Auswahl ein")
bottles = len(mine("bottle"))
sh(f"am broadcast -n {PKG}/.ActionReceiver -a {PKG}.WIDGET_BOTTLENOW")
until("Flasche ohne Auswahl fehlt", lambda: len(mine("bottle")) == bottles + 1, 90)
assert mine("bottle")[-1]["data"]["ml"] == mine("bottle")[0]["data"]["ml"], "nicht die übliche Menge"
sh(f"am broadcast -n {PKG}/.ActionReceiver -a {PKG}.WIDGET_BREASTNOW")
until("Stillen ohne Auswahl fehlt", lambda: "Mila trinkt" in notes(), 30)
time.sleep(2)  # schneller zählt als doppelt getippt
press("Stillen beenden")
until("Stilltimer läuft weiter", lambda: "Mila trinkt" not in notes(), 20)

step("Widgets in allen Größen, hell und dunkel, auch mit großer Schrift")
states = subprocess.run(["node", "web-tests/widgets.mjs"], capture_output=True, check=True, env={**os.environ, "TZ": "Europe/Berlin"}).stdout
(SHOTS / "widgets.json").write_bytes(states)
adb("push", str(SHOTS / "widgets.json"), "/data/local/tmp/widgets.json")
sh(f"mkdir -p /data/data/{PKG}/files && cp /data/local/tmp/widgets.json /data/data/{PKG}/files/widgets.json && chmod 644 /data/data/{PKG}/files/widgets.json && chown $(stat -c %u:%g /data/data/{PKG}) /data/data/{PKG}/files /data/data/{PKG}/files/widgets.json && restorecon -R /data/data/{PKG}/files")
sh("logcat -c")
sh(f"am start -W -n {PKG}/.WidgetGallery")
until("Die Widgets werden nicht fertig gezeichnet", lambda: "FERTIG" in sh("logcat -d -s schlummr-widgets"), 480)
print(*re.findall(r"GEWICHT (.*)", sh("logcat -d -s schlummr-widgets")), sep="\n")
faults = re.findall(r"FEHLER (.*)", sh("logcat -d -s schlummr-widgets"))
adb("pull", f"/data/data/{PKG}/files/widgets", str(SHOTS), check=False)
assert not faults, "\n".join(faults[:40])

step("Geschwister: Timer erscheint, auch wenn gerade das andere Kind gewählt ist")
until("App läuft noch", ended, 25)
t = int(sh("date +%s%3N")) - 60_000
peer([{"id": "b" * 24, "kind": "child", "name": "Ben", "birth": "2024-07-10", "updatedAt": t},
      {"id": "c" * 24, "kind": "event", "child": "b" * 24, "type": "sleep", "start": t, "end": None, "data": {}, "note": "", "by": "zwei", "updatedAt": t}])
sh(f"cmd jobscheduler run -f {PKG} 1", check=False)
until("Der Schlaf des Geschwisterkinds fehlt", lambda: "Ben schläft" in notes(), 90)
until("Keine Nachfrage nach einem vergessenen Timer geplant", lambda: "reminder.long." + "b" * 24 in sh("dumpsys alarm"), 20)
shot("geschwister")
sh(f"am broadcast -n {PKG}/.ActionReceiver -a {PKG}.STOP_SLEEP --es id {'c' * 24}")
until("Schlaf des Geschwisterkinds läuft weiter", lambda: "Ben schläft" not in notes(), 30)
until("Ende kommt nicht am Server an", lambda: any(x["id"] == "c" * 24 and x.get("end") for x in peer()), 90)

step("Medikamente: Erinnerung zur Uhrzeit, „Gegeben“, Gabe vom anderen Handy")
until("App läuft noch", ended, 25)
t = int(sh("date +%s%3N"))
hour, minute = map(int, sh("date '+%H %M'").split())
slot = hour * 60 + minute + 3
meds = {"d" * 24: "Vitamin D", "e" * 24: "Nasentropfen"}
peer([{"id": i, "kind": "event", "child": kid, "type": "plan", "start": t - 3_600_000, "end": t - 3_600_000, "note": "", "by": "zwei", "updatedAt": t,
       "data": {"name": name, "dose": "1 Tablette", "mode": "daily", "times": [slot], "until": None, "remind": True, "ended": False}} for i, name in meds.items()])
sh(f"cmd jobscheduler run -f {PKG} 1", check=False)
until("Keine Erinnerung ans Medikament geplant", lambda: all("reminder.med." + i in sh("dumpsys alarm") for i in meds), 90)
# Ohne eigene Freigabe darf Android ab Version 14 Wecker verschieben. Nach der Freigabe stellt die App sie neu, dann auf die Minute.
sh(f"appops set {PKG} SCHEDULE_EXACT_ALARM allow", check=False)


def windows():
    """Spielraum, den Android bei den Medikamenten-Weckern hat."""
    return re.findall(r"reminder\.med\.[^\n]*\n(?:[^\n]*\n){0,3}?[^\n]*window=(\S+)", sh("dumpsys alarm"))


until("Wecker sind nach der Freigabe nicht pünktlich", lambda: windows() and set(windows()) == {"0"}, 40)
until("Die Erinnerung kommt nicht", lambda: all(f"Mila: {name}" in notes() for name in meds.values()), 280)
assert '"Gegeben"' in notes(), "Taste „Gegeben“ fehlt"
sh("cmd statusbar expand-notifications")
time.sleep(2)
shot("medikamente")
sh("cmd statusbar collapse")
entry = json.dumps({"plan": "d" * 24, "name": "Vitamin D", "dose": "1 Tablette"}, ensure_ascii=True).replace('"', '\\"')
sh(f'am broadcast -n {PKG}/.ActionReceiver -a {PKG}.GIVEN --es tag med.{"d" * 24} --es child {kid} --es entry "{entry}"')
until("Meldung bleibt nach „Gegeben“ stehen", lambda: "Mila: Vitamin D" not in notes(), 20)
until("Gabe kommt nicht am Server an", lambda: any(x.get("type") == "med" and x["data"].get("plan") == "d" * 24 for x in peer()), 90)
assert "Mila: Nasentropfen" in notes(), "Die andere Erinnerung ist auch verschwunden"
t = int(sh("date +%s%3N"))
peer([{"id": "9" * 24, "kind": "event", "child": kid, "type": "med", "start": t, "end": t, "data": {"plan": "e" * 24, "name": "Nasentropfen"}, "note": "", "by": "zwei", "updatedAt": t}])
sh(f"cmd jobscheduler run -f {PKG} 1", check=False)
until("Die Meldung bleibt, obwohl das andere Handy die Gabe eingetragen hat", lambda: "Mila: Nasentropfen" not in notes(), 90)
until("Die Erinnerung für morgen fehlt", lambda: all("reminder.med." + i in sh("dumpsys alarm") for i in meds), 20)

step("Bereich „Gesundheit“ und Bericht im Druckdialog")
launch()
tap("^Gesundheit")
find("^Vitamin D ändern, 1 Tablette, Zuletzt")
shot("gesundheit")
tap("^Bericht$")
tap("^Drucken oder als PDF$")
find("(?i)save as pdf|select a printer|als pdf speichern", 60)
time.sleep(4)
shot("bericht")
sh("input keyevent 4")
time.sleep(2)
until("App nach dem Drucken nicht mehr vorn", lambda: PKG in sh("dumpsys activity activities | grep -m1 -E 'ResumedActivity'"), 20)
tap("^Heute$")
find("wach seit")

step("Abgleich in schlafendem WLAN: kein Hinweis auf einen fehlenden Server")
tap("^Einstellungen")
for _ in range(9):
    time.sleep(9)
    seen = [label(n) for n in nodes()]
    assert not any("nicht erreichbar" in x for x in seen), seen
find("Abgeglichen um")
assert not reused, f"{len(reused)} Anfragen auf einer schon beendeten Verbindung"
tap("^Heute$")
find("wach seit")

step("Alle Widgets auf den Startbildschirm legen")
launch()
find("Windel groß|Windel klein")
tap("^Einstellungen")
tap("^Widgets")
for name, provider in {"Überblick": "TodayWidget", "Schlaf": "SleepWidget", "Tageskreis": "RingWidget", "Eintragen": "QuickWidget", "Zuletzt": "AgoWidget", "Tagesverlauf": "LogWidget", "Woche": "WeekWidget", "Milchvorrat": "MilkWidget",
                       "Taste Schlaf": "SleepButton", "Taste Stillen": "BreastButton", "Taste Flasche": "BottleButton", "Taste Brei": "SolidButton", "Taste Klein": "WetButton", "Taste Groß": "DirtyButton"}.items():
    print("  ", name, flush=True)
    scroll_to(f"{name} hinzufügen")
    shot(f"widget-dialog-{provider}")
    tap("(?i)^(add to home screen|add automatically|automatically add|add)$", 40)
    until(f"Widget {name} fehlt", lambda: re.search(rf"(?s)Widgets:.*{provider}", sh("dumpsys appwidget")), 30)
sh("input keyevent 4")
sh("input keyevent 3")
time.sleep(4)
shot("widgets")
sh("input swipe 900 1000 100 1000 200")
time.sleep(2)
shot("widgets-seite-2")
wrong = re.findall(r".*(?:AppWidgetHostView.*rror|rror inflating|RemoteViews.*(?:xception|exceeds)).*", adb("logcat", "-d", timeout=60))
assert not wrong, f"Ein Widget lässt sich nicht zeichnen: {wrong[:5]}"


def drawn(what, since):
    """Zeigen alle 14 hingelegten Widgets das seit dieser Zeit? Laufende Uhren halten uiautomator ab, daher über das Protokoll."""
    lines = re.findall(r"GEZEICHNET (\d+) (.*)", sh(f"logcat -s schlummr-widgets -t '{since}'"))
    return bool(lines) and lines[-1][0] == "14" and what in lines[-1][1]


step("Hingelegte Widgets: Das Auge zeigt, was gerade ist")
since = clock()
sh(f"am broadcast -n {PKG}/.ActionReceiver -a {PKG}.WIDGET_SLEEP")
until("Auge bleibt offen, obwohl das Kind schläft", lambda: drawn("Auge zu", since), 30)
time.sleep(13)  # so lange nimmt ein zweiter Tipp den ersten zurück
shot("widgets-schlaeft")
since = clock()
sh(f"am broadcast -n {PKG}/.ActionReceiver -a {PKG}.WIDGET_WAKE")
until("Auge bleibt zu, obwohl das Kind wach ist", lambda: drawn("Auge offen", since), 30)
time.sleep(13)
shot("widgets-wach")

step("Größeres Kind: Aus Brei wird in den hingelegten Widgets Essen, mit Mahlzeit")
launch()
tap("^Heute$")
since = clock()
tap("^Ben")
find("^Essen")
until("Widgets sagen noch Brei", lambda: drawn("Essen Essen", since), 60)
shot("essen")
sh("input keyevent 3")
sh(f"am broadcast -n {PKG}/.ActionReceiver -a {PKG}.WIDGET_SOLIDNOW")
until("Mahlzeit kommt nicht am Server an", lambda: any(x.get("type") == "solid" and x.get("child") == "b" * 24 and x["data"].get("meal") in ("breakfast", "lunch", "dinner", "snack") for x in peer()), 90)

step("Töpfchen: Die Taste im Widget fragt, wo es landete")
since = clock()
t = int(sh("date +%s%3N"))
peer([{"id": "b" * 24, "kind": "child", "name": "Ben", "birth": "2024-07-10", "potty": True, "updatedAt": t},
      {"id": "8" * 24, "kind": "event", "child": "b" * 24, "type": "milk", "start": t, "end": t, "data": {"ml": 1250, "place": "freezer", "at": t}, "note": "", "by": "zwei", "updatedAt": t}])
until("App läuft noch", ended, 25)
sh(f"cmd jobscheduler run -f {PKG} 1", check=False)
until("Milchvorrat vom anderen Handy fehlt im Widget", lambda: drawn("Milch 1.250 ml", since), 90)
press("Klein eintragen")
press("Töpfchen")
until("Töpfchen kommt nicht am Server an", lambda: any(x.get("type") == "diaper" and x.get("child") == "b" * 24 and x["data"].get("where") == "potty" and x["data"]["wet"] for x in peer()), 90)
time.sleep(13)
sh(f"am broadcast -n {PKG}/.ActionReceiver -a {PKG}.WIDGET_DIRTYNOW")
until("Die Taste ohne Auswahl trägt nicht ins Töpfchen ein", lambda: any(x.get("type") == "diaper" and x.get("child") == "b" * 24 and x["data"].get("where") == "potty" and x["data"]["dirty"] for x in peer()), 90)
launch()
find("^Milchvorrat, 1.250 ml")
shot("toepfchen")
since = clock()
tap("^Mila")
find("^Brei")
until("Widgets sagen noch Essen", lambda: drawn("Essen Brei", since), 60)
tap("^Einstellungen")

step("Automatische Sicherung in einen eigenen Ordner")
sh("mkdir -p /sdcard/Documents")
launch()
find("^Automatisch sichern")
sh("input swipe 500 1500 500 900 300")  # mit zwei Kindern liegt die Zeile sonst hinter der Leiste unten
time.sleep(1)
tap("^Automatisch sichern")
tap("^Ordner auswählen$")
tap("(?i)^use this folder$", 40)
tap("(?i)^allow$", 20)
find("zuletzt heute um", 40)
shot("sicherung")
name = sh("ls /sdcard/Documents").strip()
assert re.fullmatch(r"schlummr-auto-\d{4}-\d\d-\d\d\.json", name), name
saved = json.loads(sh(f"cat /sdcard/Documents/{name}"))
assert saved["format"] == "schlummr" and any(x.get("id") == "f" * 24 for x in saved["records"])
sh("input keyevent 4")
time.sleep(1)
sh("input keyevent 4")
find("wach seit")

step("Update mit falscher Prüfsumme wird abgelehnt")
find("Version 9.9.9 ist da")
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
since = clock()
tap("^Aktualisieren$")
time.sleep(6)
shot("update-rueckfrage")
if "versionName=9.9.9" not in sh(f"dumpsys package {PKG}"):
    tap("(?i)^(update|install|aktualisieren|installieren)$", 40)
until("Update nicht installiert", lambda: "versionName=9.9.9" in sh(f"dumpsys package {PKG}"), 90)
until("Hingelegte Widgets sind nach dem Update nicht neu gezeichnet", lambda: drawn("9.9.9 Auge offen", since), 40)
until("Hinweis nach dem Update fehlt", lambda: "9.9.9 ist installiert" in notes(), 40)
sh("cmd statusbar expand-notifications")
time.sleep(2)
shot("update-hinweis")
sh("cmd statusbar collapse")
launch()
find("^Neu in Version 9.9.9")
shot("neu-in-version")
tap("^Alles klar$")
find("wach seit")
find("Windel klein|Gestillt")
shot("nach-update")

step("Keine Abstürze")
log = adb("logcat", "-d", timeout=60)
(SHOTS / "logcat.txt").write_text(log)
# Nur Abstürze der App zählen, uiautomator stolpert gelegentlich selbst. Fehler in der Oberfläche meldet chromium.
crashes, last = [], ""
for l in log.splitlines():
    if re.search(r"\bschlummr\s*: ", l):
        last = l
    # Schließt ein fertiger Hintergrundlauf seine unsichtbare Seite, meldet WebView das Ende des Anzeigeprozesses als Absturz.
    if "Renderer process" in l and "Hintergrundlauf fertig" in last:
        continue
    if re.search(rf"AndroidRuntime: Process: {PKG}|ANR in {PKG}|chromium.*Uncaught|Renderer process .*(crash|gone)|Hintergrundlauf abgebrochen", l):
        crashes.append(l)
assert log.count("Hintergrundlauf fertig") >= 3, "Hintergrundläufe wurden nicht fertig"
assert not crashes, "\n".join(crashes[:20])
print("Alles in Ordnung")
