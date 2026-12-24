#!/usr/bin/env python3
"""HTTP server with UTF-8 charset for text files."""
import hashlib
import hmac
import http.server
import json
import os
import re
import signal
import socketserver
import subprocess
import sys
import threading
import uuid
from urllib.parse import parse_qs, unquote, urlparse

BASE_DIR = os.path.dirname(os.path.abspath(__file__))
CONFIG_PATH = os.path.join(BASE_DIR, "config.json")
PID_PATH = os.path.join(BASE_DIR, "server.pid")
MOUNTS_PATH = os.path.join(BASE_DIR, "mounts.json")
FOLDERS_PATH = os.path.join(BASE_DIR, "shared-folders.json")

EXT_PREFIX = "_ext"
ALLOW_LOCAL_PICKER = True
DEFAULT_PASSWORD = "6868"
DEFAULT_PASSWORD_KIND = "default"
_settings_pass = DEFAULT_PASSWORD
_settings_kind = DEFAULT_PASSWORD_KIND
_mounts = {}
_mounts_lock = threading.RLock()  # guards mounts.json and shared-folders.json
_upload_lock = threading.Lock()  # makes "does it exist?" + move-into-place atomic


UPLOAD_DIR = "uploads"
MAX_UPLOAD_BYTES = 50 * 1024 * 1024
# Never served over HTTP: config (holds the settings password), state, sources.
BLOCKED_TOP_LEVEL = {
    "config.json", "mounts.json", "shared-folders.json", "server.py", "manage.py",
    "manage.cmd", "server.pid", "server.log", "start_server_doc_hub.vbs",
}
_WIN_RESERVED = re.compile(r"^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\..*)?$", re.I)


def _safe_name(name):
    """Make a single, safe path segment (no separators, no Windows-reserved names)."""
    name = re.sub(r'[\\/:*?"<>|\x00-\x1f]+', "-", str(name or "")).strip(" .-")
    if len(name) > 100:
        # Shorten the stem only: cutting the extension would reject the file.
        stem, ext = os.path.splitext(name)
        name = stem[:max(1, 100 - len(ext))].rstrip(" .-") + ext
    if _WIN_RESERVED.match(name):
        name = "_" + name
    return name


def _pass_ok(candidate):
    """Constant-time comparison against the settings password."""
    return hmac.compare_digest(str(candidate).encode("utf-8"), _settings_pass.encode("utf-8"))


def _is_upload_name(name):
    """True when name is exactly one visible .html/.md file name (never rewritten)."""
    return (isinstance(name, str)
            and not re.search(r"[\\/:\x00]", name)
            and not name.startswith(".")
            and bool(re.search(r"\.(html|md)\Z", name, re.I)))


def _is_bad_url(path):
    """True for URLs that may not be served, judged from the text alone."""
    clean = unquote(path.split("?", 1)[0].split("#", 1)[0]).replace("\\", "/")
    parts = [p for p in clean.split("/") if p]
    if "\x00" in clean or any(p.startswith(".") for p in parts):
        return True
    # Windows opens "x.json.", "x.json " and "x.json::$DATA" as x.json itself.
    return os.name == "nt" and any(":" in p or p != p.rstrip(" .") for p in parts)


def _parts_within(full, base):
    """Segments of full relative to base after resolving both; None when outside.

    Resolving first means letter case, 8.3 short names, links and mounts cannot
    disguise which file is really being served.
    """
    real = os.path.normcase(os.path.realpath(full))
    real_base = os.path.normcase(os.path.realpath(base))
    try:
        if os.path.commonpath([real_base, real]) != real_base:
            return None
    except ValueError:
        return None
    rel = os.path.relpath(real, real_base)
    return [] if rel == "." else rel.split(os.sep)


def _write_json_atomic(path, data):
    # Dot prefix: the temp copy (config.json holds the password) is never served.
    folder, base = os.path.split(path)
    tmp = os.path.join(folder, f".{base}.{uuid.uuid4().hex[:8]}.tmp")
    with open(tmp, "w", encoding="utf-8") as f:
        json.dump(data, f, ensure_ascii=False, indent=2)
    os.replace(tmp, path)


def ensure_config():
    """Write a default config.json on first start (the file is not in git)."""
    if not os.path.exists(CONFIG_PATH):
        _write_json_atomic(CONFIG_PATH, {
            "port": 9669, "host": "0.0.0.0",
            "allowLocalPicker": True, "settingsPassword": DEFAULT_PASSWORD,
        })


def load_allow_local_picker():
    """Local folder picker + external mounts; turn off in config.json before going public."""
    try:
        with open(CONFIG_PATH, encoding="utf-8") as f:
            return bool(json.load(f).get("allowLocalPicker", True))
    except Exception:
        return True


def load_mounts():
    try:
        with open(MOUNTS_PATH, encoding="utf-8") as f:
            data = json.load(f)
        return {str(k): str(v) for k, v in data.items()}
    except Exception:
        return {}


def register_mount(abs_path):
    """Return the mount id for abs_path, creating and persisting it if new."""
    key = hashlib.sha1(os.path.normcase(abs_path).encode("utf-8")).hexdigest()[:6]
    slug = re.sub(r"[^A-Za-z0-9_-]+", "-", os.path.basename(abs_path)).strip("-") or "folder"
    mount_id = f"{slug}-{key}"
    with _mounts_lock:
        if _mounts.get(mount_id) != abs_path:
            _mounts[mount_id] = abs_path
            _write_json_atomic(MOUNTS_PATH, _mounts)
    return mount_id


def load_shared_folders():
    """Shared folders as {id: entry}; entry is a dict (legacy files: a name string)."""
    try:
        with open(FOLDERS_PATH, encoding="utf-8") as f:
            data = json.load(f)
        return {str(k): (v if isinstance(v, dict) else {"name": str(v)})
                for k, v in data.items()}
    except Exception:
        return {}


def load_password():
    """Load the settings password from config.json; fall back to the default."""
    try:
        with open(CONFIG_PATH, encoding="utf-8") as f:
            pwd = str(json.load(f).get("settingsPassword") or DEFAULT_PASSWORD)
        return pwd, ("custom" if pwd != DEFAULT_PASSWORD else DEFAULT_PASSWORD_KIND)
    except Exception:
        return DEFAULT_PASSWORD, DEFAULT_PASSWORD_KIND


def register_shared_folder(name, entry, fid=None):
    """Store a shared-folder entry and return (id, stored entry, error).

    With fid, that entry is moved to the new path (icon and order are kept).
    Without it, an entry with the same path is updated in place; otherwise a new
    unique id is created. Read-modify-write happens under one lock.
    """
    name = str(name or "").strip()
    slug = re.sub(r"[^A-Za-z0-9_-]+", "-", name).strip("-")[:40] or "folder"
    with _mounts_lock:
        folders = load_shared_folders()
        same = next((k for k, v in folders.items()
                     if entry.get("path") and v.get("path") == entry["path"]), None)
        if fid:
            if fid not in folders:
                return None, None, "gone"
            if same and same != fid:
                return None, None, "already-shared"
            stored = {**folders[fid], **entry}
        elif same:
            # Keep the existing icon/order/type of an already-shared path.
            fid, stored = same, dict(folders[same])
        else:
            fid = f"{slug}-{uuid.uuid4().hex[:6]}"
            while fid in folders:
                fid = f"{slug}-{uuid.uuid4().hex[:6]}"
            stored = dict(entry)
        stored["name"] = name or fid
        folders[fid] = stored
        _write_json_atomic(FOLDERS_PATH, folders)
    return fid, stored, None


def save_password(new_pass):
    """Update settingsPassword in config.json (preserves other keys)."""
    global _settings_pass, _settings_kind
    cfg = {}
    try:
        with open(CONFIG_PATH, encoding="utf-8") as f:
            cfg = json.load(f)
    except Exception:
        pass
    cfg["settingsPassword"] = new_pass
    _write_json_atomic(CONFIG_PATH, cfg)
    _settings_pass = new_pass
    _settings_kind = "custom" if new_pass != DEFAULT_PASSWORD else DEFAULT_PASSWORD_KIND


def load_config():
    """Load port and host from config.json; fall back to defaults on error."""
    try:
        with open(CONFIG_PATH, encoding="utf-8") as f:
            cfg = json.load(f)
        port = int(cfg["port"])
        host = str(cfg["host"])
        return port, host
    except Exception as e:
        print(f"Warning: could not load config ({e}), using defaults", file=sys.stderr)
        return 9669, "0.0.0.0"


_PICK_SCRIPT = r'''
import sys, tkinter
from tkinter import filedialog
root = tkinter.Tk()
root.withdraw()
root.attributes("-topmost", True)
p = filedialog.askdirectory(parent=root, initialdir=sys.argv[1], title=sys.argv[2], mustexist=True)
root.destroy()
sys.stdout.buffer.write((p or "").encode("utf-8"))
'''

_pick_lock = threading.Lock()


def pick_folder_dialog(initial_dir):
    """Open a native folder dialog (in a child process) and return the chosen path.

    Returns (path, error). path is '' when the user cancels.
    """
    kwargs = {}
    if os.name == "nt":
        kwargs["creationflags"] = subprocess.CREATE_NO_WINDOW
    try:
        proc = subprocess.run(
            [sys.executable, "-c", _PICK_SCRIPT, initial_dir, "Chọn thư mục tài liệu"],
            capture_output=True,
            timeout=300,
            **kwargs,
        )
    except subprocess.TimeoutExpired:
        return "", "timeout"
    if proc.returncode != 0:
        return "", "no-dialog"
    return proc.stdout.decode("utf-8", "replace").strip(), None


def resolve_initial_dir(current, root):
    """Map a folder path stored by the UI ('docs/md/' or '_ext/<id>/') to an existing absolute dir, else root."""
    parts = [p for p in str(current or "").replace("\\", "/").split("/") if p]
    base = None
    if len(parts) >= 2 and parts[0] == EXT_PREFIX:
        with _mounts_lock:
            base = _mounts.get(parts[1])
        parts = parts[2:]
    elif parts:
        base = root
    if not base or not ALLOW_LOCAL_PICKER or any(p in (".", "..") for p in parts):
        return root
    full = os.path.realpath(os.path.join(base, *parts))
    return full if os.path.isdir(full) else root


class Handler(http.server.SimpleHTTPRequestHandler):
    def send_header(self, keyword, value):
        if keyword.lower() == 'content-type' and 'charset=' not in value.lower():
            value = f'{value}; charset=utf-8'
        super().send_header(keyword, value)

    def translate_path(self, path):
        parts = unquote(path.split("?", 1)[0].split("#", 1)[0]).split("/")
        if len(parts) > 2 and parts[1] == EXT_PREFIX:
            nowhere = os.path.join(self.directory, "__ext_not_found__")
            with _mounts_lock:
                base = _mounts.get(parts[2])
            # Mounts are readable by everyone on the LAN; only the picker
            # dialog itself stays localhost-only (ALLOW_LOCAL_PICKER).
            if not base or not os.path.isdir(base):
                return nowhere
            rest = [
                p for p in parts[3:]
                if p and p not in (".", "..") and not os.path.splitdrive(p)[0]
                and os.sep not in p and (not os.altsep or os.altsep not in p)
            ]
            full = os.path.join(base, *rest)
            real_base = os.path.realpath(base)
            try:
                inside = os.path.commonpath(
                    [os.path.normcase(real_base), os.path.normcase(os.path.realpath(full))]
                ) == os.path.normcase(real_base)
            except ValueError:
                inside = False
            return full if inside else nowhere
        return super().translate_path(path)

    def end_headers(self):
        # Uploaded HTML must not run with the hub's origin (it could read the
        # settings password from sessionStorage): sandbox it into an opaque origin.
        # Decided from the resolved file, not the URL text (/Uploads/x.html).
        path = getattr(self, "path", None)  # unset when the request line is bad
        rel = None
        if path and "\x00" not in unquote(path):
            rel = _parts_within(self.translate_path(path), self.directory)
        if rel and rel[0].lower() == UPLOAD_DIR:
            self.send_header("Content-Security-Policy",
                             "sandbox allow-scripts allow-popups allow-forms allow-modals")
            self.send_header("X-Content-Type-Options", "nosniff")
        # Documents are replaced in place (upload overwrite, edits on disk).
        # Without this the browser guesses a freshness time and keeps showing
        # the old copy; "no-cache" makes it revalidate (304 when unchanged).
        if path and not path.startswith("/api/"):  # API replies set no-store
            self.send_header("Cache-Control", "no-cache")
        super().end_headers()

    def _is_blocked(self):
        """True for config/source files and dot-files, however the URL spells them."""
        if _is_bad_url(self.path):
            return True
        full = self.translate_path(self.path)
        # BASE_DIR as well: a mount or another working directory can reach it.
        for base in (self.directory, BASE_DIR):
            rel = _parts_within(full, base)
            if rel and (rel[0].lower() in BLOCKED_TOP_LEVEL
                        or any(p.startswith(".") for p in rel)):
                return True
        return False

    def do_GET(self):
        route = unquote(self.path.split("?", 1)[0]).rstrip("/") or "/"
        if route == "/api/shared-folders":
            return self._api_list_shared()
        if route == "/api/config":
            # Login-free feature flags the UI needs before any unlock.
            return self._json(200, {"ok": True, "allowLocalPicker": bool(ALLOW_LOCAL_PICKER)})
        if route == "/api/check-password":
            # Login-free: is the password still the default one? Also reports
            # whether the local folder picker is enabled (UI hides the 📂 button).
            return self._json(200, {
                "ok": True,
                "isDefault": _settings_kind == DEFAULT_PASSWORD_KIND,
                "allowLocalPicker": bool(ALLOW_LOCAL_PICKER),
            })
        if self._is_blocked():
            return self.send_error(404)
        super().do_GET()

    def do_HEAD(self):
        if self._is_blocked():
            return self.send_error(404)
        super().do_HEAD()

    def _json(self, status, payload):
        body = json.dumps(payload, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(body)

    def _is_local_request(self):
        # The dialog opens on the machine running the server, so only the
        # local user (same-origin, loopback) may trigger it.
        if self.client_address[0] not in ("127.0.0.1", "::1", "::ffff:127.0.0.1"):
            return False
        host = self.headers.get("Host", "")
        hostname = host.rsplit(":", 1)[0] if not host.startswith("[") else host.split("]")[0] + "]"
        if hostname not in ("localhost", "127.0.0.1", "[::1]"):
            return False
        origin = self.headers.get("Origin")
        if origin and urlparse(origin).netloc != host:
            return False
        return True

    def do_POST(self):
        route = self.path.split("?", 1)[0]
        if route == "/api/verify-password":
            return self._api_verify_password()
        if route == "/api/set-password":
            return self._api_set_password()
        if route == "/api/folders":
            return self._api_add_folder()
        if route == "/api/upload":
            return self._api_upload()
        if route == "/api/uploads/delete":
            return self._api_delete_uploads()
        if route == "/api/shared-folders":
            return self._api_update_shared()
        if route != "/api/pick-folder":
            self.send_error(404)
            return
        body = self._read_json_body()
        current = str(body.get("path", ""))
        password = str(body.get("password", ""))
        if not ALLOW_LOCAL_PICKER:
            self._json(200, {"ok": False, "error": "disabled"})
            return
        # Localhost needs no password; LAN members must prove the settings
        # password (the dialog opens on the server machine and mounts the
        # chosen folder for the whole LAN, so it is not free to use).
        if not self._is_local_request():
            if not _pass_ok(password):
                self._json(403, {"ok": False, "error": "wrong-password"})
                return
        if not _pick_lock.acquire(blocking=False):
            self._json(409, {"ok": False, "error": "busy"})
            return
        try:
            root = os.path.realpath(self.directory)
            chosen, err = pick_folder_dialog(resolve_initial_dir(current, root))
            if err:
                self._json(200, {"ok": False, "error": err})
                return
            if not chosen:
                self._json(200, {"ok": False, "error": "cancelled"})
                return
            chosen = os.path.realpath(chosen)
            try:
                inside = os.path.commonpath(
                    [os.path.normcase(root), os.path.normcase(chosen)]
                ) == os.path.normcase(root)
            except ValueError:
                inside = False
            if inside:
                rel = os.path.relpath(chosen, root).replace(os.sep, "/")
                if rel == ".":
                    self._json(200, {"ok": False, "error": "is-root", "absolute": chosen, "root": root})
                    return
                path, mounted = rel + "/", False
            else:
                path, mounted = f"{EXT_PREFIX}/{register_mount(chosen)}/", True
            self._json(200, {
                "ok": True,
                "path": path,
                "name": os.path.basename(chosen) or chosen,
                "absolute": chosen,
                "mounted": mounted,
            })
        finally:
            _pick_lock.release()

    # ── Shared-folder & password APIs ──

    def _api_list_shared(self):
        folders = load_shared_folders()
        # The Upload folder is implicit: the UI pins it first from the upload
        # card, so it is not part of the regular folder list. Its entry (if
        # any) only carries the shared display name, sent separately.
        upload_name = ""
        out = []
        for fid, entry in folders.items():
            if not isinstance(entry, dict):
                continue
            if entry.get("path") == UPLOAD_DIR + "/":
                upload_name = str(entry.get("name") or "")
                continue
            out.append({"id": fid, **{k: v for k, v in entry.items() if v not in ("", None)}})
        self._json(200, {"ok": True, "folders": out, "uploadName": upload_name})

    def _api_update_shared(self):
        """Update (icon/name/order) or delete a shared folder. Requires the password."""
        body = self._read_json_body()
        if not _pass_ok(body.get("password", "")):
            return self._json(200, {"ok": False, "error": "wrong-password"})
        fid = str(body.get("id") or "")
        with _mounts_lock:
            folders = load_shared_folders()
            if fid not in folders:
                return self._json(200, {"ok": False, "error": "not-found"})
            entry = folders[fid]
            if body.get("delete"):
                del folders[fid]
            else:
                if isinstance(body.get("icon"), str):
                    entry["icon"] = body["icon"][:16]
                if isinstance(body.get("name"), str):
                    entry["name"] = body["name"].strip()[:100] or entry.get("name", fid)
                if isinstance(body.get("order"), int) and not isinstance(body["order"], bool):
                    entry["order"] = body["order"]
                if body.get("type") in ("html", "md"):
                    entry["type"] = body["type"]
                folders[fid] = entry
            _write_json_atomic(FOLDERS_PATH, folders)
        self._json(200, {"ok": True})

    def _content_length(self):
        """Content-Length as a non-negative int; -1 when missing/invalid."""
        try:
            n = int(self.headers.get("Content-Length", ""))
        except ValueError:
            return -1
        return n if n >= 0 else -1

    def _discard_body(self):
        """Read and drop the request body before rejecting an upload.

        Closing with unread data resets the connection, and the browser then
        reports "Failed to fetch" instead of the error sent. Capped, so an
        absurd Content-Length cannot tie up the thread.
        """
        remaining = min(self._content_length(), 4 * MAX_UPLOAD_BYTES)
        while remaining > 0:
            chunk = self.rfile.read(min(65536, remaining))
            if not chunk:
                break
            remaining -= len(chunk)

    def _reject_upload(self, error):
        self._discard_body()
        self._json(200, {"ok": False, "error": error})

    def _read_json_body(self):
        length = self._content_length()
        if length <= 0 or length > 1024 * 1024:
            return {}
        try:
            return json.loads(self.rfile.read(length).decode("utf-8"))
        except Exception:
            return {}

    def _api_verify_password(self):
        body = self._read_json_body()
        ok = _pass_ok(body.get("password", ""))
        self._json(200, {"ok": ok})


    def _api_set_password(self):
        """Change the settings password. Localhost may do it without the old
        one (recover from a forgotten password); LAN members must prove it."""
        body = self._read_json_body()
        new_pass = str(body.get("newPassword") or "").strip()
        if not new_pass:
            return self._json(200, {"ok": False, "error": "empty"})
        if not self._is_local_request():
            if not _pass_ok(body.get("password", "")):
                return self._json(200, {"ok": False, "error": "wrong"})
        save_password(new_pass)
        self._json(200, {"ok": True, "isDefault": _settings_kind == DEFAULT_PASSWORD_KIND})

    def _api_upload(self):
        """Save one uploaded .html/.md file into uploads/ (raw body).

        Query: file=<filename>, plus overwrite=1 to replace an existing file
        (otherwise the reply is error "exists"). Password in the X-Password header
        (percent-encoded). Every upload lands in the single shared "Upload"
        folder; the body is streamed to a temp file and moved into place, so a
        failed upload never leaves a half-written document.
        """
        q = parse_qs(urlparse(self.path).query)
        if not _pass_ok(unquote(self.headers.get("X-Password", ""))):
            return self._reject_upload("wrong-password")
        # Older clients (or a server that was not restarted) send folder=<name>
        # too; it is ignored now — everything lands in uploads/.
        fname = _safe_name(os.path.basename((q.get("file") or [""])[0].replace("\\", "/")))
        if not fname:
            return self._reject_upload("bad-name")
        if not re.search(r"\.(html|md)$", fname, re.I):
            return self._reject_upload("bad-type")
        length = self._content_length()
        if length < 0:
            return self._json(200, {"ok": False, "error": "bad-length"})
        if length > MAX_UPLOAD_BYTES:
            return self._reject_upload("too-large")
        root = os.path.realpath(self.directory)
        target_dir = os.path.join(root, UPLOAD_DIR)
        os.makedirs(target_dir, exist_ok=True)
        tmp = os.path.join(target_dir, f".{uuid.uuid4().hex[:8]}.part")
        dest = os.path.join(target_dir, fname)
        overwrite = (q.get("overwrite") or [""])[0] == "1"
        try:
            remaining = length
            with open(tmp, "wb") as f:
                while remaining > 0:
                    chunk = self.rfile.read(min(65536, remaining))
                    if not chunk:
                        raise ConnectionError("short body")
                    f.write(chunk)
                    remaining -= len(chunk)
            # The body is read before answering "exists", so the client gets
            # the reply instead of a dropped connection.
            with _upload_lock:
                if not overwrite and os.path.exists(dest):
                    os.remove(tmp)
                    return self._json(200, {"ok": False, "error": "exists", "file": fname})
                os.replace(tmp, dest)
        except Exception:
            try:
                os.remove(tmp)
            except OSError:
                pass
            return self._json(200, {"ok": False, "error": "write-failed"})
        self._json(200, {"ok": True, "path": UPLOAD_DIR + "/", "file": fname, "api": 2})

    def _api_delete_uploads(self):
        """Delete upload files (uploads/).

        Body: {password, file?}. With "file" only that exact file is deleted (an
        invalid value is an error); only when the key is absent is every file of
        the Upload folder deleted. Subfolders are never touched. Requires the
        settings password.
        """
        body = self._read_json_body()
        if not _pass_ok(body.get("password", "")):
            return self._json(200, {"ok": False, "error": "wrong-password"})
        root = os.path.realpath(self.directory)
        target = os.path.join(root, UPLOAD_DIR)
        if "file" in body:
            # One file: it must be a document directly inside uploads/. The name
            # is used as sent; rewriting it could delete a different file.
            single = body["file"]
            if not _is_upload_name(single):
                return self._json(200, {"ok": False, "error": "bad-name"})
            full = os.path.join(target, single)
            if not os.path.isfile(full):
                return self._json(200, {"ok": False, "error": "not-found"})
            try:
                os.remove(full)
            except OSError:
                return self._json(200, {"ok": False, "error": "write-failed"})
            self._json(200, {"ok": True, "removed": 1, "file": single})
            return
        removed = 0
        for name in os.listdir(target) if os.path.isdir(target) else []:
            if name.startswith("."):
                continue
            full = os.path.join(target, name)
            try:
                if os.path.isfile(full) and re.search(r"\.(html|md)$", name, re.I):
                    os.remove(full)
                    removed += 1
            except OSError:
                pass
        self._json(200, {"ok": True, "removed": removed})

    def _api_add_folder(self):
        """Members with the password add a shared folder; everyone on the LAN sees it."""
        body = self._read_json_body()
        if not _pass_ok(body.get("password", "")):
            return self._json(200, {"ok": False, "error": "wrong-password"})
        name = str(body.get("name") or "").strip()
        path = str(body.get("path") or "").strip().replace("\\", "/").strip("/")
        ftype = "md" if str(body.get("type", "")).lower() == "md" else "html"
        if not path:
            return self._json(200, {"ok": False, "error": "no-path"})
        if any(p in (".", "..") for p in path.split("/")):
            return self._json(200, {"ok": False, "error": "bad-path"})
        # A mount id may arrive as the bare id or as the absolute folder path
        # the browser stored in display; resolve both to a mount id.
        base = path.strip("/")
        with _mounts_lock:
            mounts = dict(_mounts)
        if base not in mounts:
            real = os.path.realpath(path) if os.path.isabs(path) else ""
            if real:
                for mid, mpath in mounts.items():
                    if os.path.realpath(mpath) == real:
                        base = mid
                        break
        base = base if base in mounts else ""
        segments = path.split("/")
        if segments[0] == EXT_PREFIX:
            # "_ext/<id>/...": what 📂 returns for a folder outside the project.
            mounted = mounts.get(segments[1]) if len(segments) > 1 else None
            full = os.path.join(mounted, *segments[2:]) if mounted else ""
            if (any(os.path.splitdrive(s)[0] for s in segments[2:])
                    or not os.path.isdir(full) or _parts_within(full, mounted) is None):
                return self._json(200, {"ok": False, "error": "not-found"})
            url = path + "/"
            display = ""
        elif base:
            # Existing mount: served at /_ext/<id>/ for everyone on the LAN.
            url = f"{EXT_PREFIX}/{base}/"
            display = base
        else:
            root = os.path.realpath(self.directory)
            full = os.path.realpath(os.path.join(root, path))
            try:
                inside = os.path.commonpath(
                    [os.path.normcase(root), os.path.normcase(full)]
                ) == os.path.normcase(root)
            except ValueError:
                inside = False
            if not inside or not os.path.isdir(full):
                return self._json(200, {"ok": False, "error": "not-found"})
            if full == root:
                return self._json(200, {"ok": False, "error": "is-root"})
            url = path.rstrip("/") + "/"
            display = ""
        # The Upload folder is built in by the UI — it never joins the shared
        # list, but its display name is stored under a fixed id so every member
        # on the LAN sees the same name.
        if url == UPLOAD_DIR + "/":
            fid, _, _ = register_shared_folder(name or "Upload", {"path": url})
            self._json(200, {"ok": True, "id": fid, "name": name or "Upload",
                             "path": url, "upload": True})
            return
        # "id" means: change the path of that shared folder, don't add another.
        entry = {"path": url, "type": ftype, "display": display}
        if isinstance(body.get("icon"), str) and body["icon"]:
            entry["icon"] = body["icon"][:16]
        fid, stored, err = register_shared_folder(
            name or os.path.basename(path.rstrip("/")) or path,
            entry,
            str(body.get("id") or "") or None,
        )
        if err:
            return self._json(200, {"ok": False, "error": err})
        self._json(200, {"ok": True, "id": fid, "name": stored["name"], "path": url,
                         "type": stored.get("type", ftype),
                         "display": stored.get("display", "")})


class Server(socketserver.ThreadingTCPServer):
    daemon_threads = True
    allow_reuse_address = True


def _check_stale_pid():
    """Check for a stale PID file and warn if the old process may still be running."""
    try:
        with open(PID_PATH, encoding="utf-8") as f:
            content = f.read().strip()
        if not content:
            return
        old_pid = int(content)
        if old_pid == os.getpid():
            return
        if os.name == "nt":
            return  # os.kill(pid, 0) would terminate the process on Windows
        try:
            os.kill(old_pid, 0)
            # Process exists — print warning but continue
            print(
                f"Warning: previous server (PID {old_pid}) may still be running",
                file=sys.stderr,
            )
        except PermissionError:
            # Process exists but we don't have permission to signal it
            print(
                f"Warning: previous server (PID {old_pid}) may still be running",
                file=sys.stderr,
            )
        except (ProcessLookupError, OSError):
            # Process is dead — stale PID file, nothing to warn about
            pass
    except (FileNotFoundError, ValueError):
        # No PID file or invalid content — nothing to check
        pass


def main():
    global ALLOW_LOCAL_PICKER
    ensure_config()
    port, host = load_config()
    ALLOW_LOCAL_PICKER = load_allow_local_picker()
    global _settings_pass, _settings_kind
    _settings_pass, _settings_kind = load_password()
    _mounts.update(load_mounts())
    # The pinned Upload section lists uploads/ before anything is uploaded.
    os.makedirs(os.path.join(os.getcwd(), UPLOAD_DIR), exist_ok=True)

    # Check for stale PID from a previous run before writing our own
    _check_stale_pid()

    # Write PID file before serving
    pid = os.getpid()
    with open(PID_PATH, "w") as f:
        f.write(str(pid))

    try:
        httpd = Server((host, port), Handler)
    except OSError:
        print(f"Port {port} đang bận...", file=sys.stderr)
        sys.exit(1)

    def shutdown_handler(signum, frame):
        threading.Thread(target=httpd.shutdown, daemon=True).start()

    signal.signal(signal.SIGINT, shutdown_handler)
    signal.signal(signal.SIGTERM, shutdown_handler)

    try:
        print(f"Serving at http://localhost:{port}")
        httpd.serve_forever()
    finally:
        httpd.server_close()
        # Remove PID file on shutdown
        try:
            os.remove(PID_PATH)
        except OSError:
            pass


if __name__ == "__main__":
    main()
