#!/usr/bin/env python3
"""schlummr-Abgleich: kleiner Server fürs Heimnetz, nur Python-Standardbibliothek.

Nimmt Änderungen entgegen und gibt zurück, was das anfragende Handy noch nicht kennt.
Kennt der Absender den hier gespeicherten Stand nicht, bekommt er ihn als Konflikt zurück und führt beide zusammen.
Bis dahin wird nichts überschrieben. Ältere Apps ohne `bases` arbeiten weiter wie bisher: der neuere Stand gewinnt.

/sealed spricht verschlüsselt (ab App 0.5.0), /sync unverschlüsselt mit älteren Apps. Unter /verbinden steht die Einladungsseite
für das zweite Handy, /health sagt, ob Datenbank und Speicher in Ordnung sind. Einmal am Tag sichert der Server seine Datenbank.
Ist sie beschädigt, legt er sie beiseite, nimmt die letzte gute Sicherung und bekommt den Rest von den Handys.

Umgebung: SCHLUMMR_TOKEN (Pflicht, mind. 16 Zeichen), SCHLUMMR_DB, SCHLUMMR_PORT, SCHLUMMR_BACKUP (Ordner, sonst „backups“ neben der
Datenbank), SCHLUMMR_WEB (optional: Web-Ordner ausliefern), SCHLUMMR_FOLDER (Ordner auf dem Gerät, nur zur Anzeige in der App)
"""
import hashlib
import hmac
import json
import math
import mimetypes
import os
import shutil
import signal
import sqlite3
import sys
import threading
import time
import uuid
import zlib
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

# Steigt nur, wenn sich hier etwas ändert. Die App vergleicht mit SERVER in js/server.js und sagt Bescheid.
VERSION = "0.5.1"
PROTOCOL = 2
MAX_BODY = 8 * 1024 * 1024
MAX_PLAIN = 64 * 1024 * 1024
KEEP_BACKUPS = 14
MB = 1024 * 1024
FREE_LOW = 500 * MB
FREE_NONE = 20 * MB

# Der Schlüssel steht hinter dem # und wird daher nie an den Server übertragen oder protokolliert.
INVITE = r"""<!doctype html><html lang="de"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>schlummr verbinden</title>
<style>body{margin:0;min-height:100vh;display:flex;flex-direction:column;justify-content:center;gap:18px;padding:28px;box-sizing:border-box;background:#1c1722;color:#f4f0f8;font:18px/1.45 system-ui,sans-serif}
h1{font-size:28px;line-height:1.15;margin:0}p{margin:0;color:#bbafc7;max-width:34em}a{display:block;max-width:24em;padding:17px 20px;border-radius:18px;background:#a996e4;color:#1a1420;font-weight:700;text-align:center;text-decoration:none}a.b{background:#3d3448;color:#f4f0f8}</style></head>
<body><h1>Mit schlummr verbinden</h1><p id="t">Dieses Handy bekommt danach Kind und Einträge vom anderen Handy.</p><a id="o" href="#">In schlummr öffnen</a><p>Noch nicht installiert? Erst die App laden, dann den Code noch einmal scannen.</p><a class="b" href="https://github.com/Labushuya/schlummr/releases/latest">App laden</a>
<script>const k=decodeURIComponent(location.hash.slice(1)),o=document.getElementById('o');if(k.length<16){document.getElementById('t').textContent='Dieser Link ist unvollständig. Bitte den Code in der App noch einmal scannen.';o.remove()}else{const u=location.origin+location.pathname.replace(/\/verbinden\/?$/,'');o.href='intent://verbinden?u='+encodeURIComponent(u)+'&t='+encodeURIComponent(k)+'#Intent;scheme=schlummr;package=io.github.labushuya.schlummr;end'}</script></body></html>"""


class Seal:
    """Verschlüsselung zwischen App und Server, Gegenstücke: Seal.kt und js/seal.js.

    Aufbau: Zufallswert (16) + Geheimtext + Prüfwert (32). Der Schlüsselstrom ist HMAC-SHA512 im Zählermodus, der Prüfwert HMAC-SHA256
    über Bezug, Zufallswert und Geheimtext. Jede Richtung hat eigene Schlüssel. Der Bezug einer Antwort ist der Zufallswert der
    Anfrage, daher lässt sich keine alte Antwort unterschieben. Der Zugangsschlüssel selbst wird nie übertragen.
    """

    NONE = bytes(16)

    def __init__(self, token):
        key = lambda label: hmac.digest(token.encode(), f"schlummr/1/{label}".encode(), "sha256")
        self.keys = {way: (key(f"{way}-enc"), key(f"{way}-mac")) for way in ("c2s", "s2c")}

    @staticmethod
    def _xor(key, nonce, data):
        blocks = (len(data) + 63) // 64
        stream = b"".join(hmac.digest(key, nonce + i.to_bytes(8, "big"), "sha512") for i in range(blocks))[: len(data)]
        return (int.from_bytes(data, "big") ^ int.from_bytes(stream, "big")).to_bytes(len(data), "big")

    def seal(self, way, about, plain, nonce=None):
        enc, mac = self.keys[way]
        nonce = nonce or os.urandom(16)
        text = self._xor(enc, nonce, zlib.compress(plain))
        return nonce + text + hmac.digest(mac, about + nonce + text, "sha256")

    def open(self, way, about, data):
        """Klartext oder None, wenn der Schlüssel nicht passt."""
        enc, mac = self.keys[way]
        nonce, text, tag = data[:16], data[16:-32], data[-32:]
        if len(data) < 48 or not hmac.compare_digest(hmac.digest(mac, about + nonce + text, "sha256"), tag):
            return None
        z = zlib.decompressobj()
        plain = z.decompress(self._xor(enc, nonce, text), MAX_PLAIN)
        return None if z.unconsumed_tail else plain


class Keys:
    """Der gültige Zugangsschlüssel. Sperrt ein Handy ein anderes aus, gilt ein neuer. Eine Änderung in .env hat immer Vorrang."""

    def __init__(self, token, file):
        self.file, self.env = file, hashlib.sha256(token.encode()).hexdigest()
        if file and file.exists():
            try:
                saved = json.loads(file.read_text())
                if saved["env"] == self.env:
                    token = saved["token"]
            except (ValueError, KeyError, OSError):
                print("Schlüsseldatei nicht lesbar, es gilt der Schlüssel aus .env", file=sys.stderr, flush=True)
        self.use(token)

    def use(self, token):
        self.token, self.seal = token, Seal(token)

    def replace(self, token):
        if self.file:
            part = self.file.with_suffix(".part")
            part.unlink(missing_ok=True)
            with open(os.open(part, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600), "w") as f:
                json.dump({"env": self.env, "token": token}, f)
                f.flush()
                os.fsync(f.fileno())
            part.replace(self.file)
        self.use(token)


class Trouble(Exception):
    """Der Server kann gerade nicht speichern: „storage“ (kein Platz) oder „database“ (beschädigt, wird gerade erneuert)."""


def broken(e):
    return type(e) is sqlite3.DatabaseError


class Db:
    def __init__(self, path, backups=None):
        self.lock = threading.RLock()
        self.path, self.backups = path, backups
        self.trouble = None
        self.saved = 0
        self.open()

    # ---- Öffnen und heilen
    def open(self):
        try:
            self._open()
        except sqlite3.DatabaseError as e:
            if not broken(e) or self.path == ":memory:":
                raise
            self.heal()

    def _open(self, fresh=False):
        self.con = sqlite3.connect(self.path, check_same_thread=False)
        try:
            self.con.execute("PRAGMA journal_mode=WAL")
            self.check()
            self.con.execute("CREATE TABLE IF NOT EXISTS rec(id TEXT PRIMARY KEY, updated INTEGER NOT NULL, seq INTEGER NOT NULL, json TEXT NOT NULL)")
            self._column("rec", "dev TEXT NOT NULL DEFAULT ''")
            self.con.execute("CREATE INDEX IF NOT EXISTS rec_seq ON rec(seq)")
            self.con.execute("CREATE TABLE IF NOT EXISTS device(id TEXT PRIMARY KEY, name TEXT NOT NULL, app TEXT NOT NULL, seen INTEGER NOT NULL)")
            self._column("device", "cursor INTEGER")
            self.con.execute("CREATE TABLE IF NOT EXISTS meta(k TEXT PRIMARY KEY, v TEXT NOT NULL)")
            self.con.execute(f"INSERT OR {'REPLACE' if fresh else 'IGNORE'} INTO meta VALUES('server', ?)", (uuid.uuid4().hex,))
            self.server = self.con.execute("SELECT v FROM meta WHERE k='server'").fetchone()[0]
            self.con.commit()
        except BaseException:
            self.con.close()
            raise

    def _column(self, table, column):
        if column.split()[0] not in [c[1] for c in self.con.execute(f"PRAGMA table_info({table})")]:
            self.con.execute(f"ALTER TABLE {table} ADD COLUMN {column}")

    def check(self):
        if self.con.execute("PRAGMA quick_check(1)").fetchone()[0] != "ok":
            raise sqlite3.DatabaseError("quick_check")

    def heal(self):
        """Beschädigte Datenbank beiseitelegen und mit der letzten guten Sicherung weitermachen. Die neue Kennung bringt die Handys dazu,
        noch einmal alles zu schicken, daher fehlt danach nichts."""
        print("Datenbank beschädigt, wird erneuert", file=sys.stderr, flush=True)
        with self.lock:
            try:
                self.con.close()
            except sqlite3.Error:
                pass
            path = Path(self.path)
            aside = path.with_name(time.strftime("kaputt-%Y-%m-%d-%H%M%S.db"))
            for end in ("", "-wal", "-shm"):
                old = Path(self.path + end)
                if old.exists():
                    old.replace(str(aside) + end)
            for old in sorted(path.parent.glob("kaputt-*.db"))[:-2]:
                for end in ("", "-wal", "-shm"):
                    Path(str(old) + end).unlink(missing_ok=True)
            for good in sorted(self.backups.glob("schlummr-????-??-??.db"), reverse=True) if self.backups else []:
                try:
                    shutil.copyfile(good, path)
                    self._open(fresh=True)
                    return print(f"Weiter mit der Sicherung {good.name}", file=sys.stderr, flush=True)
                except (sqlite3.Error, OSError):
                    for end in ("", "-wal", "-shm"):
                        Path(self.path + end).unlink(missing_ok=True)
            self._open(fresh=True)

    def failed(self, e):
        """Fehler beim Speichern einordnen. Eine beschädigte Datenbank wird sofort erneuert."""
        print(f"Fehler: {e}", file=sys.stderr, flush=True)
        if broken(e) and self.path != ":memory:":
            self.heal()
            return Trouble("database")
        self.trouble = "storage"
        return Trouble("storage")

    # ---- Zustand
    def free(self):
        return shutil.disk_usage(Path(self.path).resolve().parent).free if self.path != ":memory:" else FREE_LOW

    def health(self):
        """None, wenn alles in Ordnung ist."""
        try:
            with self.lock:
                self.con.execute("SELECT json FROM rec ORDER BY seq DESC LIMIT 1").fetchone()
            return "storage" if self.free() < FREE_NONE else self.trouble
        except (sqlite3.Error, OSError):
            return "database"

    def backup(self, folder):
        """Prüft und sichert die Datenbank einmal am Tag im laufenden Betrieb und behält die letzten Tage."""
        target = folder / time.strftime("schlummr-%Y-%m-%d.db")
        if target.exists():
            self.saved = max(self.saved, int(target.stat().st_mtime * 1000))
            return False
        folder.mkdir(parents=True, exist_ok=True)
        part = target.with_suffix(".part")
        part.unlink(missing_ok=True)
        try:
            with self.lock:
                self.check()
        except sqlite3.DatabaseError as e:
            raise self.failed(e) from e
        copy = sqlite3.connect(part)
        try:
            with self.lock:
                self.con.backup(copy)
        finally:
            copy.close()
        part.rename(target)
        self.saved = int(time.time() * 1000)
        for old in sorted(folder.glob("schlummr-????-??-??.db"))[:-KEEP_BACKUPS]:
            old.unlink()
        return True

    def close(self):
        with self.lock:
            self.con.close()

    # ---- Abgleich
    def sync(self, cursor, changes, bases=None, device=None):
        try:
            with self.lock:
                answer = self._sync(cursor, changes, bases or {}, device or {})
        except sqlite3.Error as e:
            raise self.failed(e) from e
        self.trouble = None
        return answer

    def _sync(self, cursor, changes, bases, device):
        now, dev = int(time.time() * 1000), device.get("id", "")
        with self.con:
            seq = self.con.execute("SELECT COALESCE(MAX(seq),0) FROM rec").fetchone()[0]
            known = self.con.execute("SELECT cursor FROM device WHERE id=?", (dev,)).fetchone()
            # Das Handy kennt einen Stand, den es hier nicht gibt: Server neu aufgesetzt oder aus einer Sicherung zurückgeholt.
            # Mit der Antwort 0 schickt es alles noch einmal und bekommt alles noch einmal.
            lost = cursor > seq or bool(known and known[0] is not None and cursor > known[0])
            if lost:
                cursor = 0
            sent, answer, conflicts = {}, {}, {}
            for r in changes:
                rid, updated = r["id"], int(r["updatedAt"])
                row = self.con.execute("SELECT updated, json, dev FROM rec WHERE id=?", (rid,)).fetchone()
                if row and row[0] == updated and json.loads(row[1]) == r:
                    continue
                # Vom selben Handy zuletzt geschrieben: Dann ist es nur eine Fortsetzung, auch wenn die Antwort verloren ging.
                if row and rid in bases and bases[rid] != row[0] and not (dev and row[2] == dev):
                    conflicts[rid] = json.loads(row[1])
                    continue
                if row and row[0] >= updated:
                    if row[0] > updated:
                        answer[rid] = json.loads(row[1])
                    continue
                seq += 1
                sent[rid] = updated
                self.con.execute(
                    "INSERT INTO rec(id,updated,seq,json,dev) VALUES(?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET updated=excluded.updated, seq=excluded.seq, json=excluded.json, dev=excluded.dev",
                    (rid, updated, seq, json.dumps(r, ensure_ascii=False, separators=(",", ":")), dev),
                )
            for rid, updated, js in self.con.execute("SELECT id, updated, json FROM rec WHERE seq>? ORDER BY seq", (cursor,)):
                if sent.get(rid) != updated and rid not in conflicts:
                    answer[rid] = json.loads(js)
            upto = 0 if lost else seq
            if dev:
                self.con.execute(
                    "INSERT INTO device(id,name,app,seen,cursor) VALUES(?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET name=excluded.name, app=excluded.app, seen=excluded.seen, cursor=excluded.cursor",
                    (dev, device.get("name", ""), device.get("app", ""), now, upto),
                )
        return {
            "v": PROTOCOL, "join": True, "server": self.server, "now": now, "cursor": upto, "changes": list(answer.values()),
            "conflicts": list(conflicts.values()), "devices": self.devices(), "version": VERSION, "built": BUILT, "saved": self.saved,
            "folder": FOLDER, "free": self.free() // MB, "low": self.free() < FREE_LOW,
        }

    def devices(self):
        return [dict(zip(("id", "name", "app", "seen"), d)) for d in self.con.execute("SELECT id, name, app, seen FROM device ORDER BY seen DESC LIMIT 12")]

    def forget(self, dev):
        """Handy aus der Liste nehmen. Meldet es sich noch einmal, steht es wieder darin."""
        try:
            with self.lock, self.con:
                self.con.execute("DELETE FROM device WHERE id=?", (dev,))
                return {"devices": self.devices()}
        except sqlite3.Error as e:
            raise self.failed(e) from e


def built():
    """Wann das Grundsystem des Containers zuletzt erneuert wurde, in Millisekunden. 0 außerhalb des Containers."""
    try:
        return int(Path("/built").read_text()) * 1000
    except (OSError, ValueError):
        return 0


BUILT = built()
FOLDER = os.environ.get("SCHLUMMR_FOLDER", "")[:300]


def number(v):
    return isinstance(v, (int, float)) and not isinstance(v, bool) and math.isfinite(v) and abs(v) < 2**53


def valid(body):
    if not isinstance(body, dict) or not isinstance(body.get("cursor"), int) or not isinstance(body.get("changes"), list):
        return False
    bases, device = body.get("bases", {}), body.get("device", {})
    if not isinstance(bases, dict) or not all(number(v) for v in bases.values()):
        return False
    if not isinstance(device, dict) or not all(isinstance(device.get(k, ""), str) and len(device.get(k, "")) <= 64 for k in ("id", "name", "app")):
        return False
    return all(
        isinstance(r, dict) and isinstance(r.get("id"), str) and 0 < len(r["id"]) <= 64
        and number(r.get("updatedAt")) and r.get("kind") in ("event", "child")
        for r in body["changes"]
    )


def make_handler(db, keys, web):
    class Handler(BaseHTTPRequestHandler):
        server_version = "schlummr"
        sys_version = ""
        protocol_version = "HTTP/1.1"
        timeout = 20

        def log_message(self, fmt, *args):
            sys.stderr.write("%s %s\n" % (self.address_string(), fmt % args))

        def log_request(self, code="-", size="-"):
            # Nur was schiefgeht: Der Speicher eines Raspberry Pi ist kein Ort für ein Protokoll jeder Anfrage.
            if not isinstance(code, int) or code >= 400:
                super().log_request(code, size)

        def reply(self, status, body=b"", ctype="application/json; charset=utf-8", extra=None):
            self.send_response(status)
            self.send_header("Content-Type", ctype)
            self.send_header("Content-Length", str(len(body)))
            self.send_header("Cache-Control", "no-store")
            self.send_header("X-Content-Type-Options", "nosniff")
            for name, value in (extra or {}).items():
                self.send_header(name, value)
            if status >= 400:
                self.send_header("Connection", "close")
                self.close_connection = True
            self.end_headers()
            self.wfile.write(body)

        def do_POST(self):
            if self.path not in ("/sync", "/sealed"):
                return self.reply(404)
            if self.path == "/sync" and not hmac.compare_digest(self.headers.get("Authorization", "").encode(), f"Bearer {keys.token}".encode()):
                return self.reply(401)
            try:
                size = int(self.headers.get("Content-Length", "0"))
            except ValueError:
                return self.reply(400)
            if not 0 < size <= MAX_BODY:
                return self.reply(413)
            return (self.plain if self.path == "/sync" else self.sealed)(self.rfile.read(size))

        def plain(self, data):
            """Apps bis 0.4.1."""
            try:
                body = json.loads(data)
            except ValueError:
                return self.reply(400)
            if not valid(body):
                return self.reply(400)
            try:
                self.reply(200, json.dumps(db.sync(body["cursor"], body["changes"], body.get("bases"), body.get("device")), ensure_ascii=False).encode())
            except Trouble:
                self.reply(503)

        def sealed(self, data):
            seal = keys.seal
            try:
                text = seal.open("c2s", Seal.NONE, data)
                if text is None:
                    return self.reply(401)
                answer = self.answer(json.loads(text))
            except (ValueError, zlib.error):
                return self.reply(400)
            except Trouble as e:
                answer = {"error": str(e)}
            if answer is None:
                return self.reply(400)
            self.reply(200, seal.seal("s2c", data[:16], json.dumps(answer, ensure_ascii=False).encode()), "application/octet-stream")

        def answer(self, body):
            op = body.get("op") if isinstance(body, dict) else None
            if op == "sync" and valid(body):
                return db.sync(body["cursor"], body["changes"], body.get("bases"), body.get("device"))
            drop = body.get("drop") if op in ("forget", "lock") else None
            if not isinstance(drop, str) or not 0 < len(drop) <= 64:
                return None
            if op == "lock":
                # Neuer Schlüssel für alle: Das verlorene Handy kommt nicht mehr herein, die übrigen scannen den QR-Code neu.
                token = body.get("token")
                if not isinstance(token, str) or not 16 <= len(token) <= 200 or not token.isascii():
                    return None
                try:
                    keys.replace(token)
                except OSError as e:
                    print(f"Neuer Schlüssel nicht gespeichert: {e}", file=sys.stderr, flush=True)
                    raise Trouble("storage") from e
                print("Zugangsschlüssel erneuert", flush=True)
            return db.forget(drop)

        def do_GET(self):
            path = self.path.split("?")[0]
            if path == "/health":
                bad = db.health()
                return self.reply(503 if bad else 200, json.dumps({"ok": not bad, "version": VERSION, **({"problem": bad} if bad else {})}).encode())
            if path.rstrip("/") == "/verbinden":
                return self.reply(200, INVITE.encode(), "text/html; charset=utf-8", {"Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; base-uri 'none'", "Referrer-Policy": "no-referrer"})
            if not web:
                return self.reply(404)
            target = (web / (path.lstrip("/") or "index.html")).resolve()
            if web not in target.parents or not target.is_file():
                return self.reply(404)
            ctype = "text/javascript" if target.suffix == ".js" else mimetypes.guess_type(target.name)[0] or "application/octet-stream"
            self.reply(200, target.read_bytes(), ctype)

    return Handler


def nightly(db, folder):
    while True:
        try:
            if db.backup(folder):
                print(f"Datenbank gesichert nach {folder}", flush=True)
        except (OSError, sqlite3.Error, Trouble) as e:
            print(f"Sicherung fehlgeschlagen: {e}", file=sys.stderr, flush=True)
        time.sleep(3600)


def main():
    token = os.environ.get("SCHLUMMR_TOKEN", "")
    if len(token) < 16:
        sys.exit("SCHLUMMR_TOKEN fehlt oder ist kürzer als 16 Zeichen. Vorschlag: openssl rand -hex 16")
    path = os.environ.get("SCHLUMMR_DB", "schlummr.db")
    stored = path != ":memory:"
    folder = Path(os.environ.get("SCHLUMMR_BACKUP") or Path(path).resolve().parent / "backups") if stored else None
    db = Db(path, folder)
    keys = Keys(token, Path(path).resolve().with_name("schlummr.key") if stored else None)
    if stored:
        threading.Thread(target=nightly, args=(db, folder), daemon=True).start()
    web = Path(os.environ["SCHLUMMR_WEB"]).resolve() if os.environ.get("SCHLUMMR_WEB") else None
    port = int(os.environ.get("SCHLUMMR_PORT", "8787"))
    server = ThreadingHTTPServer(("0.0.0.0", port), make_handler(db, keys, web))
    # Als erster Prozess im Container bekommt Python sonst kein Stoppsignal mit und wird nach zehn Sekunden abgewürgt.
    signal.signal(signal.SIGTERM, lambda *_: sys.exit(0))
    print(f"schlummr-Abgleich {VERSION} auf Port {port}", flush=True)
    try:
        server.serve_forever()
    finally:
        db.close()


if __name__ == "__main__":
    main()
