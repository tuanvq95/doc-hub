#!/usr/bin/env python3
"""HTTP server with UTF-8 charset for text files."""
import hashlib
import http.server
import json
import os
import re
import signal
import socketserver
import subprocess
import sys
import threading
from urllib.parse import unquote, urlparse

CONFIG_PATH = os.path.join(os.path.dirname(os.path.abspath(__file__)), "config.json")
PID_PATH = os.path.join(os.path.dirname(os.path.abspath(__file__)), "server.pid")
MOUNTS_PATH = os.path.join(os.path.dirname(os.path.abspath(__file__)), "mounts.json")
FOLDERS_PATH = os.path.join(os.path.dirname(os.path.abspath(__file__)), "shared-folders.json")

EXT_PREFIX = "_ext"
ALLOW_LOCAL_PICKER = True
DEFAULT_PASSWORD = "6868"
DEFAULT_PASSWORD_KIND = "default"
_settings_pass = DEFAULT_PASSWORD
_settings_kind = DEFAULT_PASSWORD_KIND
_mounts = {}
_mounts_lock = threading.Lock()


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
            with open(MOUNTS_PATH, "w", encoding="utf-8") as f:
                json.dump(_mounts, f, ensure_ascii=False, indent=2)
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


def register_shared_folder(name, entry):
    """Store the shared-folder entry (id derived from the name) and return its id."""
    name = str(name or "").strip()
    slug = re.sub(r"[^A-Za-z0-9_-]+", "-", name).strip("-") or "folder"
    folders = load_shared_folders()
    fid = None
    for k in folders:
        if k.startswith(slug + "-"):
            fid = k
            break
    if fid is None:
        key = hashlib.sha1((name + "|" + str(len(folders))).encode("utf-8")).hexdigest()[:6]
        fid = f"{slug}-{key}"
    entry = dict(entry)
    entry["name"] = name or fid
    folders[fid] = entry
    with _mounts_lock:
        with open(FOLDERS_PATH, "w", encoding="utf-8") as f:
            json.dump(folders, f, ensure_ascii=False, indent=2)
    return fid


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
    with open(CONFIG_PATH, "w", encoding="utf-8") as f:
        json.dump(cfg, f, ensure_ascii=False, indent=2)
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
        return 9091, "0.0.0.0"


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

    def do_GET(self):
        route = unquote(self.path.split("?", 1)[0]).rstrip("/") or "/"
        if route == "/api/shared-folders":
            return self._api_list_shared()
        if route == "/api/config":
            """Login-free feature flags the UI needs before any unlock."""
            return self._json(200, {"ok": True, "allowLocalPicker": bool(ALLOW_LOCAL_PICKER)})
        if route == "/api/check-password":
            """Login-free check: is the password still the default one?
            Also reports whether the local folder picker is enabled, so the
            UI can hide the 📂 button instead of erroring after a click."""
            return self._json(200, {
                "ok": True,
                "isDefault": _settings_kind == DEFAULT_PASSWORD_KIND,
                "allowLocalPicker": bool(ALLOW_LOCAL_PICKER),
            })
        super().do_GET()

    def do_HEAD(self):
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
        if route == "/api/shared-folders":
            return self._api_update_shared()
        if route != "/api/pick-folder":
            self.send_error(404)
            return
        length = int(self.headers.get("Content-Length") or 0)
        current = ""
        password = ""
        if length:
            try:
                body = json.loads(self.rfile.read(length).decode("utf-8"))
                current = body.get("path", "")
                password = str(body.get("password", ""))
            except Exception:
                current = ""
        if not ALLOW_LOCAL_PICKER:
            self._json(200, {"ok": False, "error": "disabled"})
            return
        # Localhost needs no password; LAN members must prove the settings
        # password (the dialog opens on the server machine and mounts the
        # chosen folder for the whole LAN, so it is not free to use).
        if not self._is_local_request():
            if password != _settings_pass:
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
        out = []
        for fid, entry in folders.items():
            out.append({"id": fid, **{k: v for k, v in entry.items() if v not in ("", None)}})
        self._json(200, {"ok": True, "folders": out})

    def _api_update_shared(self):
        """Update (icon/name/order) or delete a shared folder. Requires the password."""
        body = self._read_json_body()
        if str(body.get("password", "")) != _settings_pass:
            return self._json(200, {"ok": False, "error": "wrong-password"})
        fid = str(body.get("id") or "")
        folders = load_shared_folders()
        if fid not in folders:
            return self._json(200, {"ok": False, "error": "not-found"})
        entry = folders[fid]
        if body.get("delete"):
            del folders[fid]
        else:
            for key in ("icon", "name", "order"):
                if key in body:
                    entry[key] = body[key]
            folders[fid] = entry
        with _mounts_lock:
            with open(FOLDERS_PATH, "w", encoding="utf-8") as f:
                json.dump(folders, f, ensure_ascii=False, indent=2)
        self._json(200, {"ok": True})

    def _read_json_body(self):
        length = int(self.headers.get("Content-Length") or 0)
        if not length:
            return {}
        try:
            return json.loads(self.rfile.read(length).decode("utf-8"))
        except Exception:
            return {}

    def _api_verify_password(self):
        body = self._read_json_body()
        ok = str(body.get("password", "")) == _settings_pass
        self._json(200, {"ok": ok})


    def _api_set_password(self):
        """Change the settings password. Localhost may do it without the old
        one (recover from a forgotten password); LAN members must prove it."""
        body = self._read_json_body()
        new_pass = str(body.get("newPassword") or "").strip()
        if not new_pass:
            return self._json(200, {"ok": False, "error": "empty"})
        if not self._is_local_request():
            if str(body.get("password", "")) != _settings_pass:
                return self._json(200, {"ok": False, "error": "wrong"})
        save_password(new_pass)
        self._json(200, {"ok": True, "isDefault": _settings_kind == DEFAULT_PASSWORD_KIND})

    def _api_add_folder(self):
        """Members with the password add a shared folder; everyone on the LAN sees it."""
        body = self._read_json_body()
        if str(body.get("password", "")) != _settings_pass:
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
        if base not in _mounts:
            real = os.path.realpath(path) if os.path.isabs(path) else ""
            if real:
                for mid, mpath in _mounts.items():
                    if os.path.realpath(mpath) == real:
                        base = mid
                        break
        base = base if base in _mounts else ""
        if base:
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
        # Reuse the existing entry (and its icon/order) when the path is already shared.
        entry = {"path": url, "type": ftype, "display": display}
        for k, v in load_shared_folders().items():
            if isinstance(v, dict) and v.get("path") == url:
                entry = dict(v)
                break
        fid = register_shared_folder(name or os.path.basename(path.rstrip("/")) or path, entry)
        self._json(200, {"ok": True, "id": fid, "name": name or fid, "path": url,
                         "type": ftype, "display": display})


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
    port, host = load_config()
    ALLOW_LOCAL_PICKER = load_allow_local_picker()
    global _settings_pass, _settings_kind
    _settings_pass, _settings_kind = load_password()
    _mounts.update(load_mounts())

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
