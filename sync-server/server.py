#!/usr/bin/env python3
"""schlummr-Abgleich: kleiner Server fürs Heimnetz, nur Python-Standardbibliothek.

Nimmt Änderungen entgegen und gibt zurück, was das anfragende Handy noch nicht kennt.
Bei Konflikten gewinnt der Datensatz mit dem neueren `updatedAt`.

Umgebung: SCHLUMMR_TOKEN (Pflicht, mind. 16 Zeichen), SCHLUMMR_DB, SCHLUMMR_PORT, SCHLUMMR_WEB (optional: Web-Ordner ausliefern)
"""
import hmac
import json
import mimetypes
import os
import sqlite3
import sys
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

MAX_BODY = 8 * 1024 * 1024


class Db:
    def __init__(self, path):
        self.lock = threading.Lock()
        self.con = sqlite3.connect(path, check_same_thread=False)
        self.con.execute("PRAGMA journal_mode=WAL")
        self.con.execute("CREATE TABLE IF NOT EXISTS rec(id TEXT PRIMARY KEY, updated INTEGER NOT NULL, seq INTEGER NOT NULL, json TEXT NOT NULL)")
        self.con.execute("CREATE INDEX IF NOT EXISTS rec_seq ON rec(seq)")
        self.con.commit()

    def sync(self, cursor, changes):
        with self.lock, self.con:
            seq = self.con.execute("SELECT COALESCE(MAX(seq),0) FROM rec").fetchone()[0]
            # Server neu aufgesetzt: Handy kennt einen Stand, den es hier nicht gibt.
            if cursor > seq:
                cursor = 0
            sent = {}
            answer = {}
            for r in changes:
                rid, updated = r["id"], int(r["updatedAt"])
                row = self.con.execute("SELECT updated, json FROM rec WHERE id=?", (rid,)).fetchone()
                if row and row[0] >= updated:
                    if row[0] > updated:
                        answer[rid] = json.loads(row[1])
                    continue
                seq += 1
                sent[rid] = updated
                self.con.execute(
                    "INSERT INTO rec(id,updated,seq,json) VALUES(?,?,?,?) ON CONFLICT(id) DO UPDATE SET updated=excluded.updated, seq=excluded.seq, json=excluded.json",
                    (rid, updated, seq, json.dumps(r, ensure_ascii=False, separators=(",", ":"))),
                )
            for rid, updated, js in self.con.execute("SELECT id, updated, json FROM rec WHERE seq>? ORDER BY seq", (cursor,)):
                if sent.get(rid) != updated:
                    answer[rid] = json.loads(js)
            return {"cursor": seq, "changes": list(answer.values())}


def valid(body):
    if not isinstance(body, dict) or not isinstance(body.get("cursor"), int) or not isinstance(body.get("changes"), list):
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

        def reply(self, status, body=b"", ctype="application/json; charset=utf-8"):
            self.send_response(status)
            self.send_header("Content-Type", ctype)
            self.send_header("Content-Length", str(len(body)))
            self.send_header("Cache-Control", "no-store")
            self.send_header("X-Content-Type-Options", "nosniff")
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
            self.reply(200, json.dumps(db.sync(body["cursor"], body["changes"]), ensure_ascii=False).encode())

        def do_GET(self):
            path = self.path.split("?")[0]
            if path == "/health":
                return self.reply(200, b'{"ok":true}')
            if not web:
                return self.reply(404)
            target = (web / (path.lstrip("/") or "index.html")).resolve()
            if web not in target.parents or not target.is_file():
                return self.reply(404)
            ctype = "text/javascript" if target.suffix == ".js" else mimetypes.guess_type(target.name)[0] or "application/octet-stream"
            self.reply(200, target.read_bytes(), ctype)

    return Handler


def main():
    token = os.environ.get("SCHLUMMR_TOKEN", "")
    if len(token) < 16:
        sys.exit("SCHLUMMR_TOKEN fehlt oder ist kürzer als 16 Zeichen. Vorschlag: openssl rand -hex 16")
    db = Db(os.environ.get("SCHLUMMR_DB", "schlummr.db"))
    web = Path(os.environ["SCHLUMMR_WEB"]).resolve() if os.environ.get("SCHLUMMR_WEB") else None
    port = int(os.environ.get("SCHLUMMR_PORT", "8787"))
    print(f"schlummr-Abgleich auf Port {port}", flush=True)
    ThreadingHTTPServer(("0.0.0.0", port), make_handler(db, token, web)).serve_forever()


if __name__ == "__main__":
    main()
