#!/usr/bin/env python3
"""Exercise the real Worker against synthetic USB tools and a loopback-only analysis service."""
import base64
from email.parser import BytesParser
from email.policy import default
from hashlib import sha256
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import json
import os
from pathlib import Path
import socket
import struct
import subprocess
import sys
import tempfile
import threading
import time
import zlib


class AnalysisService(BaseHTTPRequestHandler):
    tasks = {}
    submissions = []
    confirmations = []

    def log_message(self, *_args):
        pass

    def reply(self, result, status=200):
        body = json.dumps(result).encode()
        self.send_response(status)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_POST(self):
        body = self.rfile.read(int(self.headers["Content-Length"]))
        if self.path == "/api.php/v2/users/login":
            self.reply({"token": "disposable-test-token"})
            return
        if self.path == "/submissions":
            header = f"Content-Type: {self.headers['Content-Type']}\r\n\r\n".encode()
            fields, attachments = {}, {}
            for part in BytesParser(policy=default).parsebytes(header + body).iter_parts():
                name = part.get_param("name", header="content-disposition")
                if name == "files[]":
                    attachments[part.get_filename()] = part.get_payload(decode=True)
                else:
                    fields.setdefault(name, []).append(part.get_payload(decode=True).decode())
            submission_id = fields["submissionId"][0]
            self.submissions.append((submission_id, fields, attachments))
            self.tasks[submission_id] = {"ok": True, "submissionId": submission_id,
                                         "status": "awaiting_confirmation", "analysisRevision": 1}
            if submission_id.startswith("deskflow-ai-ios-"):
                # Accept the upload but drop the reply. A retry must query the original ID.
                self.close_connection = True
                return
            self.reply(self.tasks[submission_id], 202)
            return
        _, _, submission_id, action = self.path.split("/")
        assert action == "confirm" and json.loads(body)["action"] == "create_bug"
        self.confirmations.append(submission_id)
        files = next(attachments for key, _, attachments in self.submissions if key == submission_id)
        self.tasks[submission_id] = {"ok": True, "submissionId": submission_id, "status": "analyzed",
                                     "outcome": {"action": "create_bug", "bugId": 42, "attachments": [
                                         {"fileName": name, "attached": True} for name in files]}}
        self.reply(self.tasks[submission_id])

    def do_GET(self):
        submission_id = self.path.split("/")[-1]
        self.reply(self.tasks.get(submission_id, {"ok": False}), 200 if submission_id in self.tasks else 404)


def png_data():
    def chunk(kind, content):
        return struct.pack(">I", len(content)) + kind + content + struct.pack(">I", zlib.crc32(kind + content))
    png = b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", 16, 16, 8, 2, 0, 0, 0))
    png += chunk(b"IDAT", zlib.compress((b"\0" + bytes(range(48))) * 16)) + chunk(b"IEND", b"")
    return "data:image/png;base64," + base64.b64encode(png).decode()


def wait_until(condition, seconds=15):
    deadline = time.monotonic() + seconds
    while time.monotonic() < deadline:
        value = condition()
        if value:
            return value
        time.sleep(.15)
    raise AssertionError("Timed out waiting for " + condition.__name__)


def run(root, worker):
    data = root / "data"
    data.mkdir()
    transports = root / "devices"
    transports.write_text("alpha device\nbravo device\n")
    ready = root / "bravo-ready"
    tool = root / "tool"
    tool.write_text(f"""#!{sys.executable}
from datetime import datetime
from pathlib import Path
import os, sys, time
name = os.path.basename(sys.argv[0])
args = sys.argv[1:]
if name == 'idevice_id':
    print('fixture-ios')
elif name == 'ideviceinfo':
    print(args[1])
elif name == 'adb' and 'devices' in args:
    print('List of devices attached')
    print(Path({str(transports)!r}).read_text(), end='')
elif name == 'adb' and 'get-state' in args:
    print('device')
elif name == 'scrcpy':
    sys.exit(1)
elif name == 'idevicesyslog' or name == 'adb' and 'logcat' in args:
    serial = args[1]
    if serial == 'bravo' and not Path({str(ready)!r}).exists():
        print('fixture logcat startup failed', file=sys.stderr)
        sys.exit(2)
    while True:
        stamp = datetime.now().strftime('%b %d %H:%M:%S.000' if name == 'idevicesyslog' else '%m-%d %H:%M:%S.000')
        print(stamp + ' ' + serial + ' background test message', flush=True)
        time.sleep(.05)
""")
    tool.chmod(0o700)
    env = {**os.environ, "DESKFLOW_DATA_DIR": str(data)}
    for name in ("adb", "idevice_id", "ideviceinfo", "idevicesyslog", "scrcpy"):
        path = root / name
        path.symlink_to(tool)
        env["DESKFLOW_" + name.upper() + "_PATH"] = str(path)

    process = connection = stream = None
    sequence = 0

    def start():
        nonlocal process, connection, stream
        sock = root / "w.sock"
        process = subprocess.Popen([*worker, "--socket", str(sock), "--parent-pid", str(os.getpid())], env=env,
                                   stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        wait_until(lambda: sock.exists() or process.poll() is not None)
        assert process.poll() is None, (data / "worker.log").read_text()
        connection = socket.socket(socket.AF_UNIX, socket.SOCK_STREAM)
        connection.settimeout(25)
        connection.connect(str(sock))
        stream = connection.makefile("rwb")

    def stop():
        if stream:
            stream.close()
        if connection:
            connection.close()
        if process and process.poll() is None:
            process.terminate()
            try:
                assert process.wait(timeout=12) == 0
            except subprocess.TimeoutExpired:
                process.kill()
                process.wait()
                raise

    def rpc(method, *args, allow_failure=False):
        nonlocal sequence
        sequence += 1
        stream.write((json.dumps({"id": str(sequence), "method": method, "args": args}) + "\n").encode())
        stream.flush()
        while True:
            message = json.loads(stream.readline())
            if message.get("id") == str(sequence):
                assert message["ok"], (method, message)
                result = message["result"]
                if isinstance(result, dict) and not allow_failure:
                    assert result.get("ok"), (method, result)
                return result

    def active(method, serial):
        return next((Path(row["path"]) for row in rpc(method, serial)["records"] if row["active"]), None)

    def log_records_ready():
        a = active("get_android_log_records", "alpha")
        i = active("get_ios_log_records", "fixture-ios")
        return (a, i) if a and i and a.stat().st_size and i.stat().st_size else None

    try:
        start()
        duplicate = subprocess.run([*worker, "--socket", str(root / "duplicate.sock")], env=env,
                                   capture_output=True, timeout=10)
        assert duplicate.returncode != 0 and "写入锁" in duplicate.stderr.decode()
        assert rpc("save_config", {"analysis_endpoint_mode": "local"}, allow_failure=True)["analysis_endpoint_effective_mode"] == "local"
        rpc("save_zentao_config", "http://127.0.0.1:8011", "fixture", "only-for-this-test")
        rpc("set_device_observation", True, True)
        alpha, iphone = wait_until(log_records_ready)
        assert "alpha" in alpha.read_text() and "fixture-ios" in iphone.read_text()
        wait_until(lambda: "fixture logcat startup failed" in (data / "worker.log").read_text())
        ready.touch()
        def bravo_has_data():
            path = active("get_android_log_records", "bravo")
            return path if path and path.stat().st_size else None
        bravo = wait_until(bravo_has_data)
        assert "bravo" in bravo.read_text() and "bravo" not in alpha.read_text()
        transports.write_text("bravo device\n")
        wait_until(lambda: active("get_android_log_records", "alpha") is None)
        transports.write_text("alpha device\nbravo device\n")
        wait_until(lambda: active("get_android_log_records", "alpha"))
        print("PASS writer exclusivity, Android/iOS autodiscovery, capture error reporting and reconnect isolation", flush=True)

        png = png_data()
        shots = [rpc("import_screenshot", png, "android:alpha")["history_id"] for _ in range(2)]
        rpc("phone_screenshot_select", "android:alpha", shots)
        assert all(item["selected"] for item in rpc("phone_screenshot_history", "android:alpha"))
        stages = [Path(rpc("phone_screenshot_stage", shot, png, "fixture.png")["item"]["path"]) for shot in shots]
        image = lambda path: {"path": str(path), "role": "defect_screenshot"}
        screenshot = rpc("submit_screenshot_ai_analysis", str(stages[0]), "Test product", "Test prompt", "", [image(stages[1])])
        assert len(AnalysisService.submissions[-1][2]) == 2
        rpc("delete_screenshot_history", shots[0])
        assert stages[0].exists() and [row["id"] for row in rpc("phone_screenshot_history", "android:alpha")] == shots[1:]

        monitor = rpc("start_android_monitor", "alpha", "Fixture Alpha", [])
        raw_log = Path(monitor["session_path"]) / "logs" / "all.log"
        wait_until(lambda: "background test message" in raw_log.read_text())
        frozen = rpc("stop_android_monitor")
        fresh_image = rpc("stage_submission_image", png, "fresh.png")["item"]["path"]
        fresh = rpc("submit_android_monitor_ai_analysis", frozen["session_id"], 0, 15, "Test product",
                    "Test prompt", "", "", [image(fresh_image)], "", False)
        assert fresh["submission_id"].startswith("deskflow-ai-")

        android = rpc("submit_android_log_record_ai_analysis", "alpha", alpha.name, 0, 15, "Test product",
                      "Test prompt", "", "", [image(rpc("stage_submission_image", png, "a.png")["item"]["path"])], "", False)
        assert android["submission_id"].startswith("deskflow-ai-log-") and "平台：Android" in AnalysisService.submissions[-1][1]["prompt"][0]
        manual = rpc("submit_android_log_record_ai_analysis", "alpha", alpha.name, 0, 15, "Test product",
                     "Test prompt", "Manual description", "", [image(rpc("stage_submission_image", png, "manual.png")["item"]["path"])], "", False)
        assert manual["submission_id"].startswith("deskflow-manual-log-")

        ios_record = Path(rpc("start_ios_log", "fixture-ios")["path"])
        wait_until(lambda: ios_record.stat().st_size > 0)
        rpc("stop_ios_log")
        ios_image = rpc("stage_submission_image", png, "i.png")["item"]["path"]
        ios_args = ("fixture-ios", str(ios_record), 0, "Test product", "Test prompt", "", "", [image(ios_image)], "", "", False)
        failed = rpc("submit_ios_log_ai_analysis", *ios_args, allow_failure=True)
        assert not failed["ok"] and failed["submission_id"].startswith("deskflow-ai-ios-")
        count = len(AnalysisService.submissions)
        assert rpc("submit_ios_log_ai_analysis", *ios_args)["submission_id"] == failed["submission_id"]
        assert len(AnalysisService.submissions) == count

        now = int(time.time() * 1000)
        logs = rpc("stage_canvas_logs", [{"serial": "alpha", "platform": "android", "timestamp": now},
                                       {"serial": "fixture-ios", "platform": "ios", "timestamp": now}])["items"]
        paths = [Path(item["path"]) for item in logs]
        assert "Device: alpha" in paths[0].read_text() and "Device: fixture-ios" in paths[1].read_text()
        composite = rpc("stage_submission_image", png, "canvas.png")["item"]["path"]
        canvas = rpc("submit_screenshot_ai_analysis", composite, "Test product", "Comparison prompt", "", [], list(map(str, paths)))
        assert [name.split("-")[0] for name in AnalysisService.submissions[-1][2] if name.endswith(".txt")] == ["android", "ios"]
        print("PASS Android and iOS single-device multipart, manual submission, screenshot multi-select and Canvas two-source multipart", flush=True)

        canvas_id = canvas["submission_id"]
        confirmed = rpc("confirm_android_monitor_analysis", canvas_id, "create_bug", "request-1", 1, "")
        assert confirmed["outcome"]["bugId"] == 42
        wait_until(lambda: not all(path.exists() for path in paths) and not alpha.exists() and not ios_record.exists())
        assert not any(path.exists() for path in paths) and stages[0].exists()
        assert rpc("confirm_android_monitor_analysis", canvas_id, "create_bug", "request-2", 1, "")["outcome"]["bugId"] == 42
        assert AnalysisService.confirmations.count(canvas_id) == 1
        assert all(path.exists() for path in wait_until(log_records_ready))
        stop()
        start()
        pending = rpc("phone_screenshot_pending")
        assert {row["submission_id"] for row in pending}.issuperset({screenshot["submission_id"], failed["submission_id"]})
        assert stages[0].exists() and rpc("get_android_monitor_analysis", failed["submission_id"])["submission_id"] == failed["submission_id"]
        assert [row["id"] for row in rpc("phone_screenshot_history", "android:alpha")] == shots[1:]
        rpc("confirm_android_monitor_analysis", screenshot["submission_id"], "create_bug", "request-shot", 1, "")
        wait_until(lambda: not any(path.exists() for path in stages))
        print("PASS confirmed Bug ID cleanup, live capture continuity, restart recovery and duplicate confirmation prevention")
        stop()
        orphan_socket = root / "parent-exited.sock"
        launch = """import os, pathlib, subprocess, sys, time
sock = pathlib.Path(sys.argv[1])
worker = subprocess.Popen([*sys.argv[2:], '--socket', str(sock), '--parent-pid', str(os.getpid())])
for _ in range(150):
    if sock.exists():
        sys.exit(0)
    if worker.poll() is not None:
        sys.exit(2)
    time.sleep(.02)
sys.exit(3)
"""
        subprocess.run([sys.executable, "-c", launch, str(orphan_socket), *worker], env=env, check=True, timeout=8)
        wait_until(lambda: not orphan_socket.exists(), seconds=5)
        start()
        assert rpc("get_storage_overview")["ok"]
        print("PASS parent exit retires its Worker and releases the journal lock")
    finally:
        stop()
        if (data / "zentao_config.json").exists():
            account = sha256(str(data / "zentao_config.json").encode()).hexdigest().upper()
            subprocess.run(["/usr/bin/security", "delete-generic-password", "-s", "com.deskflow.zentao", "-a", account],
                           capture_output=True, check=False)


if __name__ == "__main__":
    worker = sys.argv[1:] or ["dotnet", str(Path(__file__).resolve().parents[1] / "bin/Debug/net8.0/DeskFlowWorker.dll")]
    with ThreadingHTTPServer(("127.0.0.1", 8011), AnalysisService) as server:
        threading.Thread(target=server.serve_forever, daemon=True).start()
        try:
            with tempfile.TemporaryDirectory(dir="/private/tmp", prefix="df-core-") as directory:
                run(Path(directory), worker)
        finally:
            server.shutdown()
