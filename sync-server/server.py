#!/usr/bin/env python3
"""schlummr-Abgleich: kleiner Server fürs Heimnetz, nur Python-Standardbibliothek.

Nimmt Änderungen entgegen und gibt zurück, was das anfragende Handy noch nicht kennt.
Kennt der Absender den hier gespeicherten Stand nicht, bekommt er ihn als Konflikt zurück und führt beide zusammen.
Bis dahin wird nichts überschrieben. Ältere Apps ohne `bases` arbeiten weiter wie bisher: der neuere Stand gewinnt.

Unter /verbinden steht die Einladungsseite für das zweite Handy. Einmal am Tag sichert der Server seine Datenbank selbst.

Umgebung: SCHLUMMR_TOKEN (Pflicht, mind. 16 Zeichen), SCHLUMMR_DB, SCHLUMMR_PORT, SCHLUMMR_BACKUP (Ordner, sonst „backups“ neben der
Datenbank), SCHLUMMR_WEB (optional: Web-Ordner ausliefern)
"""
import hmac
import json
import mimetypes
import os
import sqlite3
import sys
import threading
import time
import uuid
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

MAX_BODY = 8 * 1024 * 1024
PROTOCOL = 2
KEEP_BACKUPS = 14

# Der Schlüssel steht hinter dem # und wird daher nie an den Server übertragen oder protokolliert.
INVITE = r"""<!doctype html><html lang="de"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>schlummr verbinden</title>
<style>body{margin:0;min-height:100vh;display:flex;flex-direction:column;justify-content:center;gap:18px;padding:28px;box-sizing:border-box;background:#1c1722;color:#f4f0f8;font:18px/1.45 system-ui,sans-serif}
h1{font-size:28px;line-height:1.15;margin:0}p{margin:0;color:#bbafc7;max-width:34em}a{display:block;max-width:24em;padding:17px 20px;border-radius:18px;background:#a996e4;color:#1a1420;font-weight:700;text-align:center;text-decoration:none}a.b{background:#3d3448;color:#f4f0f8}</style></head>
<body><h1>Mit schlummr verbinden</h1><p id="t">Dieses Handy bekommt danach Kind und Einträge vom anderen Handy.</p><a id="o" href="#">In schlummr öffnen</a><p>Noch nicht installiert? Erst die App laden, dann den Code noch einmal scannen.</p><a class="b" href="https://github.com/Labushuya/schlummr/releases/latest">App laden</a>
<script>const k=decodeURIComponent(location.hash.slice(1)),o=document.getElementById('o');if(k.length<16){document.getElementById('t').textContent='Dieser Link ist unvollständig. Bitte den Code in der App noch einmal scannen.';o.remove()}else{const u=location.origin+location.pathname.replace(/\/verbinden\/?$/,'');o.href='intent://verbinden?u='+encodeURIComponent(u)+'&t='+encodeURIComponent(k)+'#Intent;scheme=schlummr;package=io.github.labushuya.schlummr;end'}</script></body></html>"""


class Db:
    def __init__(self, path):
        self.lock = threading.Lock()
        self.con = sqlite3.connect(path, check_same_thread=False)
        self.con.execute("PRAGMA journal_mode=WAL")
        self.con.execute("CREATE TABLE IF NOT EXISTS rec(id TEXT PRIMARY KEY, updated INTEGER NOT NULL, seq INTEGER NOT NULL, json TEXT NOT NULL)")
        if "dev" not in [c[1] for c in self.con.execute("PRAGMA table_info(rec)")]:
            self.con.execute("ALTER TABLE rec ADD COLUMN dev TEXT NOT NULL DEFAULT ''")
        self.con.execute("CREATE INDEX IF NOT EXISTS rec_seq ON rec(seq)")
        self.con.execute("CREATE TABLE IF NOT EXISTS device(id TEXT PRIMARY KEY, name TEXT NOT NULL, app TEXT NOT NULL, seen INTEGER NOT NULL)")
        self.con.execute("CREATE TABLE IF NOT EXISTS meta(k TEXT PRIMARY KEY, v TEXT NOT NULL)")
        self.con.execute("INSERT OR IGNORE INTO meta VALUES('server', ?)", (uuid.uuid4().hex,))
        self.server = self.con.execute("SELECT v FROM meta WHERE k='server'").fetchone()[0]
        self.con.commit()

    def backup(self, folder):
        """Sichert die Datenbank einmal am Tag im laufenden Betrieb und behält die letzten Tage."""
        target = folder / time.strftime("schlummr-%Y-%m-%d.db")
        if target.exists():
            return False
        folder.mkdir(parents=True, exist_ok=True)
        part = target.with_suffix(".part")
        part.unlink(missing_ok=True)
        copy = sqlite3.connect(part)
        try:
            with self.lock:
                self.con.backup(copy)
        finally:
            copy.close()
        part.rename(target)
        for old in sorted(folder.glob("schlummr-????-??-??.db"))[:-KEEP_BACKUPS]:
            old.unlink()
        return True

    def sync(self, cursor, changes, bases=None, device=None):
        now = int(time.time() * 1000)
        bases, dev = bases or {}, (device or {}).get("id", "")
        with self.lock, self.con:
            if dev:
                self.con.execute(
                    "INSERT INTO device VALUES(?,?,?,?) ON CONFLICT(id) DO UPDATE SET name=excluded.name, app=excluded.app, seen=excluded.seen",
                    (dev, device.get("name", ""), device.get("app", ""), now),
                )
            seq = self.con.execute("SELECT COALESCE(MAX(seq),0) FROM rec").fetchone()[0]
            # Server neu aufgesetzt: Handy kennt einen Stand, den es hier nicht gibt.
            if cursor > seq:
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
            devices = [dict(zip(("id", "name", "app", "seen"), d)) for d in self.con.execute("SELECT id, name, app, seen FROM device ORDER BY seen DESC LIMIT 12")]
        return {"v": PROTOCOL, "join": True, "server": self.server, "now": now, "cursor": seq, "changes": list(answer.values()), "conflicts": list(conflicts.values()), "devices": devices}


def valid(body):
    if not isinstance(body, dict) or not isinstance(body.get("cursor"), int) or not isinstance(body.get("changes"), list):
        return False
    bases, device = body.get("bases", {}), body.get("device", {})
    if not isinstance(bases, dict) or not all(isinstance(v, (int, float)) for v in bases.values()):
        return False
    if not isinstance(device, dict) or not all(isinstance(device.get(k, ""), str) and len(device.get(k, "")) <= 64 for k in ("id", "name", "app")):
        return False
    return all(
        isinstance(r, dict) and isinstance(r.get("id"), str) and 0 < len(r["id"]) <= 64
        and isinstance(r.get("updatedAt"), (int, float)) and r.get("kind") in ("event", "child")
        for r in body["changes"]
    )


def make_handler(db, token, web):
    class Handler(BaseHTTPRequestHandler):
        server_version = "schlummr"
        sys_version = ""
        protocol_version = "HTTP/1.1"
        timeout = 20

        def log_message(self, fmt, *args):
            sys.stderr.write("%s %s\n" % (self.address_string(), fmt % args))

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
            if self.path != "/sync":
                return self.reply(404)
            given = self.headers.get("Authorization", "")
            if not hmac.compare_digest(given.encode(), f"Bearer {token}".encode()):
                return self.reply(401)
            try:
                size = int(self.headers.get("Content-Length", "0"))
            except ValueError:
                return self.reply(400)
            if not 0 < size <= MAX_BODY:
                return self.reply(413)
            try:
                body = json.loads(self.rfile.read(size))
            except ValueError:
                return self.reply(400)
            if not valid(body):
                return self.reply(400)
            self.reply(200, json.dumps(db.sync(body["cursor"], body["changes"], body.get("bases"), body.get("device")), ensure_ascii=False).encode())

        def do_GET(self):
            path = self.path.split("?")[0]
            if path == "/health":
                return self.reply(200, b'{"ok":true}')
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
        except (OSError, sqlite3.Error) as e:
            print(f"Sicherung fehlgeschlagen: {e}", file=sys.stderr, flush=True)
        time.sleep(3600)


def main():
    token = os.environ.get("SCHLUMMR_TOKEN", "")
    if len(token) < 16:
        sys.exit("SCHLUMMR_TOKEN fehlt oder ist kürzer als 16 Zeichen. Vorschlag: openssl rand -hex 16")
    path = os.environ.get("SCHLUMMR_DB", "schlummr.db")
    db = Db(path)
    if path != ":memory:":
        folder = Path(os.environ.get("SCHLUMMR_BACKUP") or Path(path).resolve().parent / "backups")
        threading.Thread(target=nightly, args=(db, folder), daemon=True).start()
    web = Path(os.environ["SCHLUMMR_WEB"]).resolve() if os.environ.get("SCHLUMMR_WEB") else None
    port = int(os.environ.get("SCHLUMMR_PORT", "8787"))
    print(f"schlummr-Abgleich auf Port {port}", flush=True)
    ThreadingHTTPServer(("0.0.0.0", port), make_handler(db, token, web)).serve_forever()


if __name__ == "__main__":
    main()
