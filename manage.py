#!/usr/bin/env python3
"""Doc Hub server manager: interactive terminal menu + CLI (Windows)."""
import argparse
import json
import os
import socket
import subprocess
import sys
import time

if os.name != "nt":
    sys.exit("manage.py hiện chỉ hỗ trợ Windows.")

ROOT = os.path.dirname(os.path.abspath(__file__))
MANAGE = os.path.join(ROOT, "manage.py")
SERVER = os.path.join(ROOT, "server.py")
PID_FILE = os.path.join(ROOT, "server.pid")
LOG_FILE = os.path.join(ROOT, "server.log")
STATE_FILE = os.path.join(ROOT, ".manage-state.json")
CONFIG_FILE = os.path.join(ROOT, "config.json")
MOUNTS_FILE = os.path.join(ROOT, "mounts.json")
LNK = os.path.join(
    os.environ.get("APPDATA", ""),
    "Microsoft", "Windows", "Start Menu", "Programs", "Startup", "doc_hub.lnk",
)
NO_WINDOW = subprocess.CREATE_NO_WINDOW
MODE_LABEL = {"background": "chạy nền (ẩn)", "console": "console"}

if sys.stdout is None:
    sys.stdout = open(os.devnull, "w")
if sys.stderr is None:
    sys.stderr = open(os.devnull, "w")
try:
    import ctypes
    ctypes.windll.kernel32.SetConsoleOutputCP(65001)
    ctypes.windll.kernel32.SetConsoleMode(ctypes.windll.kernel32.GetStdHandle(-11), 7)
    sys.stdout.reconfigure(encoding="utf-8")
except Exception:
    pass

INTERACTIVE = False


def paint(code, text):
    return f"\033[{code}m{text}\033[0m"


green = lambda t: paint("32", t)
red = lambda t: paint("31", t)
yellow = lambda t: paint("33", t)
cyan = lambda t: paint("36", t)
dim = lambda t: paint("90", t)
bold = lambda t: paint("1", t)


def ok(msg): print(green("✔ ") + msg)
def err(msg): print(red("✘ ") + msg)
def info(msg): print(cyan("• ") + msg)


def read_config():
    try:
        with open(CONFIG_FILE, encoding="utf-8") as f:
            cfg = json.load(f)
        return int(cfg.get("port", 9669)), str(cfg.get("host", "0.0.0.0"))
    except Exception:
        return 9669, "0.0.0.0"


def load_state():
    try:
        with open(STATE_FILE, encoding="utf-8") as f:
            return json.load(f)
    except Exception:
        return {}


def save_state(**kw):
    state = load_state()
    state.update(kw)
    with open(STATE_FILE, "w", encoding="utf-8") as f:
        json.dump(state, f)


def run_quiet(args):
    return subprocess.run(args, capture_output=True, creationflags=NO_WINDOW)


def process_image(pid):
    out = run_quiet(["tasklist", "/FI", f"PID eq {pid}", "/FO", "CSV", "/NH"]).stdout
    line = out.decode("mbcs", "replace").strip()
    return line.split('","')[0].strip('"') if line.startswith('"') else None


def is_python(image):
    return bool(image) and image.lower().startswith("python")


def read_pid():
    try:
        with open(PID_FILE, encoding="utf-8") as f:
            return int(f.read().strip())
    except Exception:
        return None


def port_open(port):
    s = socket.socket()
    s.settimeout(0.4)
    try:
        s.connect(("127.0.0.1", port))
        return True
    except OSError:
        return False
    finally:
        s.close()


def listener_pid(port):
    out = run_quiet(["netstat", "-ano", "-p", "TCP"]).stdout.decode("mbcs", "replace")
    for line in out.splitlines():
        p = line.split()
        if len(p) >= 5 and p[1].rsplit(":", 1)[-1] == str(port) and p[2] in ("0.0.0.0:0", "[::]:0"):
            try:
                return int(p[4])
            except ValueError:
                pass
    return None


def server_status():
    """state: running | port-busy | stopped"""
    port, _ = read_config()
    pid = read_pid()
    if pid and is_python(process_image(pid)):
        return {"state": "running", "pid": pid, "port": port, "orphan": False}
    lp = listener_pid(port)
    if lp:
        image = process_image(lp)
        if is_python(image):
            return {"state": "running", "pid": lp, "port": port, "orphan": True}
        return {"state": "port-busy", "pid": lp, "image": image, "port": port}
    return {"state": "stopped", "port": port}


def lan_ip():
    s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
    try:
        s.connect(("10.255.255.255", 1))
        return s.getsockname()[0]
    except OSError:
        return None
    finally:
        s.close()


def autostart_state():
    """None = off, 'ok' = on (current folder), 'stale' = on but old/moved."""
    if not os.path.exists(LNK):
        return None
    try:
        with open(LNK, "rb") as f:
            data = f.read()
    except OSError:
        return "stale"
    for enc in ("utf-16le", "mbcs"):
        try:
            if ROOT.encode(enc) in data and "manage.py".encode(enc) in data:
                return "ok"
        except UnicodeEncodeError:
            pass
    return "stale"


def python_exes():
    exe = sys.executable
    folder = os.path.dirname(exe)
    py = os.path.join(folder, "python.exe")
    pyw = os.path.join(folder, "pythonw.exe")
    return (py if os.path.exists(py) else exe), (pyw if os.path.exists(pyw) else None)


def confirm(question, default=False):
    if not INTERACTIVE:
        return True
    ans = input(f"{question} [{'Y/n' if default else 'y/N'}]: ").strip().lower()
    return default if not ans else ans in ("y", "yes", "c", "co", "có")


def print_status():
    st = server_status()
    port, host = read_config()
    mode = load_state().get("mode")
    if st["state"] == "running":
        extra = f"PID {st['pid']}" + (f", {MODE_LABEL[mode]}" if mode in MODE_LABEL else "")
        if st["orphan"]:
            extra += ", không có server.pid"
        line = green("● ĐANG CHẠY") + dim(f"  ({extra})")
    elif st["state"] == "port-busy":
        line = red("● CỔNG BỊ CHIẾM") + dim(f"  (PID {st['pid']} {st.get('image') or ''} không phải server này)")
    else:
        line = red("● ĐÃ DỪNG")
    print(f"  Trạng thái : {line}")
    urls = [f"http://localhost:{port}"]
    ip = lan_ip()
    if host in ("0.0.0.0", "::") and ip:
        urls.append(f"http://{ip}:{port}")
    print(f"  Địa chỉ    : {'   '.join(urls)}")
    auto = autostart_state()
    auto_txt = {None: dim("✘ Tắt"), "ok": green("✔ Bật"),
                "stale": yellow("! Bật nhưng cấu hình cũ/thư mục đã đổi, hãy cài lại")}[auto]
    print(f"  Auto start : {auto_txt}")
    print(f"  Log        : {dim(LOG_FILE)}")


def tail_log(lines=30):
    try:
        with open(LOG_FILE, "rb") as f:
            data = f.read()[-20000:].decode("utf-8", "replace").splitlines()
    except OSError:
        return "(chưa có log)"
    return "\n".join(data[-lines:])


def start(mode):
    st = server_status()
    if st["state"] == "running":
        info(f"Server đã chạy sẵn (PID {st['pid']}).")
        return True
    if st["state"] == "port-busy":
        err(f"Cổng {st['port']} đang bị PID {st['pid']} ({st.get('image')}) chiếm. Hãy đổi port trong config.json.")
        return False
    py, _ = python_exes()
    env = dict(os.environ, PYTHONUNBUFFERED="1")
    save_state(mode=mode)
    if mode == "console":
        info("Chế độ console: log hiện trực tiếp. Nhấn Ctrl+C để dừng và quay lại.")
        proc = subprocess.Popen([py, SERVER], cwd=ROOT, env=env)
        while True:
            try:
                proc.wait()
                break
            except KeyboardInterrupt:
                try:
                    proc.wait(timeout=5)
                except (KeyboardInterrupt, subprocess.TimeoutExpired):
                    proc.kill()
                break
        print()
        info("Server đã dừng.")
        return True

    try:
        if os.path.getsize(LOG_FILE) > 1_000_000:
            os.replace(LOG_FILE, LOG_FILE + ".old")
    except OSError:
        pass
    with open(LOG_FILE, "ab") as log:
        proc = subprocess.Popen(
            [py, SERVER], cwd=ROOT, env=env, stdin=subprocess.DEVNULL, stdout=log, stderr=log,
            creationflags=NO_WINDOW | subprocess.DETACHED_PROCESS | subprocess.CREATE_NEW_PROCESS_GROUP,
        )
    port = st["port"]
    for _ in range(40):
        if port_open(port):
            ok(f"Server đang chạy nền (PID {proc.pid}) tại http://localhost:{port}")
            return True
        if proc.poll() is not None:
            break
        time.sleep(0.2)
    err("Server không khởi động được. Log gần nhất:")
    print(dim(tail_log(15)))
    return False


def stop():
    st = server_status()
    if st["state"] == "stopped":
        info("Server đang không chạy.")
        _rm(PID_FILE)
        return True
    if st["state"] == "port-busy":
        err(f"Cổng {st['port']} do PID {st['pid']} ({st.get('image')}) giữ, không phải server này nên không dừng.")
        return False
    if st["orphan"] and not confirm(
        f"Không có server.pid; dừng tiến trình python PID {st['pid']} đang giữ cổng {st['port']}?"
    ):
        info("Đã hủy.")
        return False
    run_quiet(["taskkill", "/PID", str(st["pid"]), "/F", "/T"])
    for _ in range(25):
        if not port_open(st["port"]):
            break
        time.sleep(0.2)
    _rm(PID_FILE)
    if port_open(st["port"]):
        err("Không dừng được server.")
        return False
    ok("Đã dừng server.")
    return True


def restart(mode=None):
    mode = mode or load_state().get("mode") or "background"
    if server_status()["state"] != "stopped" and not stop():
        return False
    return start(mode)


def autostart_on():
    py, pyw = python_exes()
    env = dict(
        os.environ,
        LNK_PATH=LNK, LNK_TARGET=pyw or py, LNK_DIR=ROOT,
        LNK_ARGS=f'"{MANAGE}" start --background --quiet',
    )
    ps = (
        "$s=(New-Object -ComObject WScript.Shell).CreateShortcut($env:LNK_PATH);"
        "$s.TargetPath=$env:LNK_TARGET;$s.Arguments=$env:LNK_ARGS;"
        "$s.WorkingDirectory=$env:LNK_DIR;$s.WindowStyle=7;$s.Description='Doc Hub server';$s.Save()"
    )
    r = subprocess.run(["powershell", "-NoProfile", "-Command", ps], env=env,
                       capture_output=True, creationflags=NO_WINDOW)
    if r.returncode != 0 or not os.path.exists(LNK):
        err("Không tạo được shortcut khởi động.")
        return False
    ok("Đã bật auto start: server tự chạy nền mỗi khi đăng nhập Windows.")
    info("Nếu di chuyển thư mục DocunentHub, hãy cài lại auto start.")
    return True


def autostart_off():
    if not os.path.exists(LNK):
        info("Auto start chưa được bật.")
        return True
    _rm(LNK)
    ok("Đã tắt auto start.")
    return True


def uninstall():
    print(yellow("Gỡ cài đặt sẽ: dừng server, tắt auto start, xóa server.pid / server.log / file trạng thái."))
    print(dim("Mã nguồn, thư mục docs và config.json được giữ nguyên."))
    if not confirm("Tiếp tục gỡ cài đặt?"):
        info("Đã hủy.")
        return False
    if server_status()["state"] == "running":
        stop()
    autostart_off()
    for p in (PID_FILE, LOG_FILE, LOG_FILE + ".old", STATE_FILE,
              os.path.join(ROOT, "shared-folders.json")):
        _rm(p)
    if os.path.exists(MOUNTS_FILE) and confirm("Xóa luôn mounts.json (danh sách thư mục ngoài đã chọn)?"):
        _rm(MOUNTS_FILE)
    ok("Đã gỡ cài đặt. Muốn dùng lại, chạy manage.cmd rồi chọn Khởi động.")
    return True


def _rm(path):
    try:
        os.remove(path)
    except OSError:
        pass


def choose_mode(default):
    default = default if default in MODE_LABEL else "background"
    print(f"  Chế độ chạy: [1] nền (ẩn)   [2] console (xem log trực tiếp)   Enter = giữ {MODE_LABEL[default]}")
    ans = input("  > ").strip()
    return {"1": "background", "2": "console"}.get(ans, default)


MENU = [
    ("1", "Khởi động - chạy nền (ẩn)", lambda: start("background")),
    ("2", "Khởi động - chạy console (xem log trực tiếp)", lambda: start("console")),
    ("3", "Dừng", stop),
    ("4", "Khởi động lại", lambda: restart(choose_mode(load_state().get("mode")))),
    ("5", "Cài auto start cùng Windows", autostart_on),
    ("6", "Gỡ auto start", autostart_off),
    ("7", "Xem log (30 dòng cuối)", lambda: print(dim(tail_log(30)))),
    ("8", "Gỡ cài đặt (uninstall)", uninstall),
    ("0", "Thoát", None),
]


def menu():
    global INTERACTIVE
    INTERACTIVE = True
    os.system("")
    while True:
        os.system("cls")
        print(bold(cyan("─" * 58)))
        print(bold(cyan("  DOC HUB · Quản lý server")))
        print(bold(cyan("─" * 58)))
        print_status()
        print(dim("─" * 58))
        for key, label, _ in MENU:
            print(f"  [{bold(key)}] {label}")
        print(dim("─" * 58))
        try:
            choice = input("Chọn: ").strip()
        except (EOFError, KeyboardInterrupt):
            print()
            return
        action = next((a for k, _, a in MENU if k == choice), False)
        if action is False:
            continue
        if action is None:
            return
        print()
        try:
            action()
        except KeyboardInterrupt:
            print()
        try:
            input(dim("\nNhấn Enter để quay lại menu..."))
        except (EOFError, KeyboardInterrupt):
            return


def main():
    global INTERACTIVE
    ap = argparse.ArgumentParser(description="Quản lý Doc Hub server (không tham số = menu tương tác)")
    sub = ap.add_subparsers(dest="cmd")
    for name in ("start", "restart"):
        p = sub.add_parser(name)
        g = p.add_mutually_exclusive_group()
        g.add_argument("--background", dest="mode", action="store_const", const="background")
        g.add_argument("--console", dest="mode", action="store_const", const="console")
        p.add_argument("--quiet", action="store_true")
    for name in ("stop", "status", "autostart-on", "autostart-off"):
        sub.add_parser(name)
    u = sub.add_parser("uninstall")
    u.add_argument("-y", "--yes", action="store_true")
    args = ap.parse_args()

    if not args.cmd:
        return menu()
    os.system("")
    if args.cmd == "start":
        return 0 if start(args.mode or load_state().get("mode") or "background") else 1
    if args.cmd == "restart":
        return 0 if restart(args.mode) else 1
    if args.cmd == "stop":
        return 0 if stop() else 1
    if args.cmd == "status":
        print_status()
        return 0
    if args.cmd == "autostart-on":
        return 0 if autostart_on() else 1
    if args.cmd == "autostart-off":
        return 0 if autostart_off() else 1
    if args.cmd == "uninstall":
        INTERACTIVE = not args.yes
        return 0 if uninstall() else 1


if __name__ == "__main__":
    sys.exit(main() or 0)
