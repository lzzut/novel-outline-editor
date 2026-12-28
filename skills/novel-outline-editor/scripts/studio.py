"""Local outline editor. Run with the path to one private book JSON file."""
import argparse
import datetime
import hashlib
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import threading
import time
import urllib.request
import uuid
import webbrowser
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import unquote, urlsplit

from assistant import ReviewError, ReviewService

ASSETS = Path(__file__).resolve().parent.parent / "assets"
FILES = {"/": ("studio.html", "text/html"), "/studio.css": ("studio.css", "text/css"),
         "/selection.js": ("selection.js", "text/javascript"), "/revisions.js": ("revisions.js", "text/javascript"),
         "/assistant.js": ("assistant.js", "text/javascript"), "/assistant.css": ("assistant.css", "text/css"),
         "/planner.js": ("planner.js", "text/javascript"), "/planner.css": ("planner.css", "text/css"),
         "/threads.js": ("threads.js", "text/javascript"), "/threads.css": ("threads.css", "text/css"),
         "/book-art.svg": ("book-art.svg", "image/svg+xml"), "/bookmark.svg": ("bookmark.svg", "image/svg+xml"), "/favicon.ico": ("book-v4.ico", "image/x-icon"),
         "/studio.js": ("studio.js", "text/javascript"), "/editor.js": ("editor.js", "text/javascript")}
LAYERS = [("whole", "总纲")]
for part, label in [("early", "前期"), ("middle", "中期"), ("late", "后期")]:
    LAYERS.extend((part + "-" + key, label + kind)
                  for key, kind in [("arc", "大纲"), ("beats", "细纲"), ("chapters", "章纲")])
LAYERS.append(("draft", "正文草稿"))
LIMIT = 32 * 1024 * 1024


def expand(book):
    if book.get("formatVersion") == 3:
        return False
    old = book["levels"]
    if len(old) not in (0, 3) or "formatVersion" in book:
        raise ValueError("不支持的大纲版本，未改动原文件。")
    levels = []
    for index, (key, name) in enumerate(LAYERS):
        level = old[index] if index < len(old) else {"summary": "", "items": []}
        level.update(id=key, name=name)
        for item in level["items"]:
            item.setdefault("id", uuid.uuid4().hex)
        levels.append(level)
    book.update(levels=levels, formatVersion=3)
    book.setdefault("requests", [])
    book.setdefault("session", {})
    return True


def validate(book):
    if not isinstance(book, dict) or book.get("formatVersion") != 3:
        raise ValueError("大纲格式不符。")
    if not isinstance(book.get("revision"), int) or not book.get("id") or not isinstance(book["title"], str):
        raise ValueError("缺少作品信息。")
    if [level["id"] for level in book["levels"]] != [key for key, _ in LAYERS]:
        raise ValueError("目录缺少层级。")
    if not 0 <= book["focus"] < len(LAYERS) or not isinstance(book["requests"], list):
        raise ValueError("大纲位置无效。")
    if not all(isinstance(fact, str) for fact in book["facts"]):
        raise ValueError("作品设定无效。")
    seen = set()
    for level in book["levels"]:
        if not isinstance(level["summary"], str) or not isinstance(level["items"], list):
            raise ValueError("提要或段落无效。")
        for item in level["items"]:
            if not item["id"] or item["id"] in seen or not all(isinstance(item[k], str) for k in ("status", "title", "text")):
                raise ValueError("大纲段落无效或重复。")
            seen.add(item["id"])
            if not isinstance(item.get('plan', {}), dict) or not isinstance(item.get('sources', []), list):
                raise ValueError("大纲关联格式不符。")
        if not isinstance(level.get("plan", {}), dict):
            raise ValueError("阶段结构格式不符。")
    if not isinstance(book.get("threads", []), list):
        raise ValueError("线索格式不符。")


def atomic(path, raw):
    with tempfile.NamedTemporaryFile("wb", dir=path.parent, delete=False) as tmp:
        tmp.write(raw)
        tmp.flush()
        os.fsync(tmp.fileno())
    try:
        os.replace(tmp.name, path)
    finally:
        Path(tmp.name).unlink(missing_ok=True)


def encode(book):
    return (json.dumps(book, ensure_ascii=False, indent=2) + "\n").encode("utf-8")


def digest(raw):
    return hashlib.sha256(raw).hexdigest()


class BookFile:
    def __init__(self, path, new_title=None):
        self.path = path
        self.folder = path.parent / "历史版本"
        self.lock = threading.RLock()
        self.reviewer = ReviewService()
        self.last_backup = 0
        if path.suffix.lower() != ".json":
            raise ValueError("请指定独立的大纲 JSON 文件。")
        if not path.exists() and new_title:
            path.parent.mkdir(parents=True, exist_ok=True)
            book = dict(id=uuid.uuid4().hex, title=new_title, focus=0, revision=1, levels=[],
                        notes=[], facts=[], question=dict(id="", text="", hint="", options=[]), handoff={})
            expand(book)
            with path.open("xb") as out:
                out.write(encode(book))
        raw = path.read_bytes()
        book = json.loads(raw.decode("utf-8-sig"))
        changed = expand(book)
        validate(book)
        if changed:
            self.backup(raw, "升级前")
            book["revision"] += 1
            atomic(path, encode(book))
        self.identity = book["id"]

    def backup(self, raw, reason):
        self.folder.mkdir(exist_ok=True)
        stamp = datetime.datetime.now().strftime("%Y%m%d-%H%M%S-%f")
        with (self.folder / f"{self.path.stem}-{stamp}-{reason}.json").open("xb") as out:
            out.write(raw)
        self.last_backup = time.monotonic()

    def read(self):
        with self.lock:
            raw = self.path.read_bytes()
            book = json.loads(raw.decode("utf-8-sig"))
            validate(book)
            if self.identity != book["id"]:
                raise ValueError("作品已切换，请重新打开。")
            return {"book": book, "stamp": digest(raw), "path": str(self.path)}

    def snapshots(self):
        files = sorted(self.folder.glob("*.json"), reverse=True)
        return [file for file in files if file.name.startswith(self.path.stem + "-")
                and file.is_file() and not file.is_symlink()]

    def save(self, payload):
        with self.lock:
            old = self.path.read_bytes()
            if digest(old) != payload["stamp"]:
                return None
            previous = json.loads(old.decode("utf-8-sig"))
            book = payload["book"]
            validate(book)
            if book["id"] != self.identity or book["revision"] != previous["revision"]:
                return None
            book["revision"] += 1
            raw = encode(book)
            if len(raw) > LIMIT:
                raise ValueError("书稿过大，请分卷。")
            def item_ids(data):
                return {i["id"] for lvl in data["levels"] for i in lvl["items"]}
            if payload.get("checkpoint") or item_ids(previous) - item_ids(book):
                self.backup(old, "修改前")
            elif not self.last_backup or time.monotonic() - self.last_backup > 300:
                self.backup(old, "自动")
            if self.path.read_bytes() != old:
                return None
            atomic(self.path, raw)
            if payload.get("checkpoint"):
                self.backup(raw, "手动")
            return {"stamp": digest(raw), "revision": book["revision"]}


class Handler(BaseHTTPRequestHandler):
    def log_message(self, *args):
        pass

    def send(self, data, status=200, mime="application/json"):
        raw = data if isinstance(data, bytes) else json.dumps(data, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", mime if mime.startswith("image/") else mime + "; charset=utf-8")
        self.send_header("Content-Length", str(len(raw)))
        self.send_header("Cache-Control", "no-store")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("Content-Security-Policy", "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; frame-ancestors 'none'; base-uri 'none'; form-action 'none'")
        self.end_headers()
        self.wfile.write(raw)

    def allowed(self, post=False):
        host = f"127.0.0.1:{self.server.server_port}"
        origin = self.headers.get("Origin")
        if (self.headers.get("Host") != host
                or (origin is not None and origin != "http://" + host)
                or (post and (not origin or self.headers.get("Content-Type") != "application/json"))
                or self.headers.get("Sec-Fetch-Site") not in (None, "same-origin", "none")):
            self.send({"error": "请从本地大纲本打开。"}, 403)
            return False
        self.server.active = time.monotonic()
        return True

    def do_GET(self):
        if not self.allowed():
            return
        route = urlsplit(self.path).path
        store = self.server.store
        try:
            if route in FILES:
                name, mime = FILES[route]
                self.send((ASSETS / name).read_bytes(), mime=mime)
            elif route == "/api/assistant/info":
                self.send(store.reviewer.info())
            elif route == "/api/book":
                self.send(store.read())
            elif route == "/api/status":
                self.send({"stamp": digest(store.path.read_bytes()), "path": str(store.path)})
            elif route == "/api/history":
                self.send([p.name for p in store.snapshots()])
            elif route == "/api/previous":
                name = unquote(urlsplit(self.path).query)
                file = next((p for p in store.snapshots() if p.name == name), None)
                if file is None:
                    self.send({"error": "找不到此版本。"}, 404)
                    return
                book = json.loads(file.read_text(encoding="utf-8-sig"))
                expand(book)
                validate(book)
                if book["id"] != store.identity:
                    raise ValueError("不是当前作品")
                self.send(book)
            else:
                self.send({}, 404)
        except (KeyError, TypeError, ValueError, OSError):
            self.send({"error": "暂时读不到大纲，请检查文件后重试。"}, 500)

    def do_POST(self):
        if not self.allowed(post=True):
            return
        if self.path not in ("/api/book", "/api/assistant/preview", "/api/assistant/send"):
            return self.send({}, 404)
        try:
            size = int(self.headers.get("Content-Length", "0"))
            if not 0 < size <= LIMIT + 4096:
                return self.send({"error": "文件大小不合适，请先导出。"}, 413)
            body = json.loads(self.rfile.read(size))
            if self.path.startswith("/api/assistant/"):
                store = self.server.store
                try:
                    result = store.reviewer.handle(self.path, body, store)
                except ReviewError as exc:
                    return self.send({"error": str(exc)}, exc.status)
                except Exception:
                    return self.send({"error": "本次分析未完成，请核对材料和本机配置。"}, 500)
                return self.send(result)
            result = self.server.store.save(body)
        except (TypeError, KeyError, ValueError, OSError):
            return self.send({"error": "未能保存，请检查大纲或磁盘。"}, 400)
        if result is None:
            return self.send({"error": "已有其他改动，请选择保留方式。"}, 409)
        self.send(result)


def open_window(url):
    if os.name == "nt":
        for folder, binary in [("ProgramFiles(x86)", "Microsoft/Edge/Application/msedge.exe"),
                               ("ProgramFiles", "Google/Chrome/Application/chrome.exe")]:
            browser = Path(os.environ.get(folder, ".")) / binary
            if browser.is_file():
                subprocess.Popen([str(browser), "--app=" + url, "--window-size=1390,920"])
                return
    webbrowser.open(url)


def main():
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument("source", type=Path)
    cli.add_argument("--port", type=int, default=59573)
    cli.add_argument("--new", metavar="TITLE")
    cli.add_argument("--open", action="store_true")
    cli.add_argument("--idle", default=0, type=int, help="Stop after N minutes with all pages closed")
    args = cli.parse_args()
    path = args.source.expanduser().resolve()
    if not 0 <= args.port <= 65535:
        cli.error("Invalid port")
    try:
        server = ThreadingHTTPServer(("127.0.0.1", args.port), Handler)
    except OSError:
        address = f"http://127.0.0.1:{args.port}/"
        client = urllib.request.build_opener(urllib.request.ProxyHandler({}))
        with client.open(address + "api/status", timeout=2) as result:
            if json.load(result).get("path") != str(path):
                raise ValueError("端口已用于另一本书，请换一个端口。")
        if args.open:
            open_window(address)
        return
    with server:
        server.store = BookFile(path, args.new)
        server.active = time.monotonic()
        server.timeout = 2
        address = f"http://127.0.0.1:{server.server_port}/"
        if sys.stdout:
            print(address, flush=True)
        if args.open:
            open_window(address)
        while not args.idle or time.monotonic() - server.active < args.idle * 60:
            server.handle_request()


if __name__ == "__main__":
    try:
        main()
    except Exception as exc:
        if sys.stderr:
            raise
        if os.name == "nt":
            import ctypes
            ctypes.windll.user32.MessageBoxW(None, str(exc), "大纲本暂时无法启动", 16)
