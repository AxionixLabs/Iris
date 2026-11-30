#!/usr/bin/env python3
"""Worker IPC regression for transport notifications; fake ADB, no device commands."""
import json
import os
from pathlib import Path
import select
import signal
import socket
import subprocess
import sys
import tempfile
import time

worker = Path(__file__).resolve().parents[1] / 'bin/Debug/net8.0/DeskFlowWorker.dll'
with tempfile.TemporaryDirectory(prefix='df-discovery-', dir='/tmp') as directory:
    root = Path(directory)
    state = root / 'transports'
    state.write_text('List of devices attached\nfixture-phone unauthorized\n')
    adb = root / 'adb'
    adb.write_text(f'#!{sys.executable}\nfrom pathlib import Path\nimport sys\ns = Path({str(state)!r}).read_text()\nif s == "failure": sys.exit(1)\nprint(s)\n')
    adb.chmod(0o700)
    sockpath = str(root / 'ipc.sock')
    process = subprocess.Popen(['dotnet', str(worker), '--socket', sockpath],
        env={**os.environ, 'DESKFLOW_DATA_DIR': directory, 'DESKFLOW_ADB_PATH': str(adb)},
        stdout=subprocess.DEVNULL, stderr=subprocess.PIPE)
    connection = None
    buffer = b''
    def event(timeout=5):
        global buffer
        deadline = time.monotonic() + timeout
        while time.monotonic() < deadline:
            if b'\n' in buffer:
                line, buffer = buffer.split(b'\n', 1)
                message = json.loads(line)
                if message.get('event') == 'macos-android-connections-changed': return message
            elif select.select([connection], [], [], max(0, deadline-time.monotonic()))[0]:
                data = connection.recv(65536)
                assert data, 'worker disconnected'
                buffer += data
            else: break
        return None
    try:
        for _ in range(100):
            if Path(sockpath).exists(): break
            assert process.poll() is None, process.stderr.read().decode()
            time.sleep(.05)
        connection = socket.socket(socket.AF_UNIX)
        connection.connect(sockpath)
        assert event(), 'initial unauthorized transport not announced'
        assert event(2.4) is None, 'unchanged transports repeatedly announced'
        state.write_text('List of devices attached\nfixture-phone device\n')
        assert event(), 'authorization transition not announced'
        state.write_text('failure')
        assert event(2.4) is None, 'query failure falsely announced device removal'
        state.write_text('List of devices attached\n')
        assert event(), 'removal not announced'
        connection.close()
        connection = socket.socket(socket.AF_UNIX)
        connection.connect(sockpath)
        buffer = b''
        assert event(), 'IPC reconnect did not resynchronize'
        print('PASS unauthorized -> device -> removal, failure isolation, IPC reconnect')
    finally:
        if connection: connection.close()
        process.send_signal(signal.SIGTERM)
        try: process.wait(timeout=10)
        except subprocess.TimeoutExpired:
            process.kill()
            raise AssertionError('discovery prevented clean shutdown')
        assert process.returncode == 0, process.stderr.read().decode()
