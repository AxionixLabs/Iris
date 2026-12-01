#!/usr/bin/env python3
"""Identity regression over real worker RPC, with loopback-only ZenTao/submission mocks.

Run after dotnet build macos-worker/DeskFlow.Worker.csproj.
Uses an isolated data directory and disposable Keychain item. Never uses application
credentials or production endpoints. Port 8011 must be free; binding fails closed.
"""
import base64
import email
import email.policy
import hashlib
import http.server
import json
import os
import pathlib
import signal
import socket
import struct
import subprocess
import tempfile
import threading
import time
import zlib

repo = pathlib.Path(__file__).resolve().parents[2]
root = pathlib.Path(tempfile.mkdtemp(prefix='df-identity-', dir='/tmp')).resolve()
requests = []
login_mode = 'ok'
submission_redirect = False
login_started = threading.Event()
login_release = threading.Event()
login_count = 0


class Stub(http.server.BaseHTTPRequestHandler):
    def log_message(self, *_):
        pass

    def reply(self, value, code=200, redirect=False):
        data = json.dumps(value).encode()
        self.send_response(code)
        self.send_header('Content-Type', 'application/json')
        self.send_header('Content-Length', str(len(data)))
        if redirect:
            self.send_header('Location', '/redirect-target')
        self.end_headers()
        self.wfile.write(data)

    def do_GET(self):
        requests.append(('GET', self.path, None))
        if self.path.startswith('/api.php/'):
            # Directory membership is deliberately unrelated to the token's owner.
            self.reply({'users': [{'account': 'alice'}, {'account': 'bob'}]})
        else:
            self.reply({'submissionId': self.path.rsplit('/', 1)[-1],
                        'status': 'awaiting_confirmation', 'analysisRevision': 1,
                        'analysis': {'assignedTo': 'developer'}})

    def do_POST(self):
        global login_count
        body = self.rfile.read(int(self.headers['Content-Length']))
        if self.path.startswith('/api.php/'):
            data = json.loads(body)
            requests.append(('LOGIN', self.path, data))
            login_count += 1
            token = f"token-for-{data['account']}-{login_count}"
            mode = login_mode
            if mode == 'blocked':
                login_started.set()
                if not login_release.wait(15):
                    self.reply({'status': 'fail'}, 503)
                    return
            if mode == 'fallback' and '/v2/' in self.path:
                self.reply({'message': 'not found'}, 404)
            elif mode == 'failed':
                self.reply({'status': 'fail', 'message': 'invalid credentials'}, 401)
            elif mode == 'http-error-token':
                self.reply({'token': token}, 401)
            elif mode == 'bad-token':
                self.reply({'token': 'bad\nidentity'})
            elif mode == 'redirect':
                self.reply({'token': token}, 307, redirect=True)
            else:
                self.reply({'token': token})
        elif self.path.endswith('/confirm'):
            data = json.loads(body)
            requests.append(('CONFIRM', self.path, data))
            self.reply({'submissionId': self.path.split('/')[-2], 'status': 'submitted'},
                       307 if submission_redirect else 200, submission_redirect)
        else:
            message = email.message_from_bytes(
                ('Content-Type: ' + self.headers['Content-Type'] + '\r\nMIME-Version: 1.0\r\n\r\n').encode() + body,
                policy=email.policy.default)
            fields = {}
            for part in message.iter_parts():
                fields.setdefault(part.get_param('name', header='content-disposition'), []).append(part.get_payload(decode=True))
            requests.append(('SUBMIT', self.path, fields))
            self.reply({'submissionId': fields['submissionId'][0].decode(),
                        'status': 'awaiting_confirmation', 'analysisRevision': 1,
                        'analysis': {'assignedTo': 'developer'}},
                       307 if submission_redirect else 202, submission_redirect)


# Own the mock endpoint before starting a worker; never use an already-running service.
server = http.server.ThreadingHTTPServer(('127.0.0.1', 8011), Stub)
threading.Thread(target=server.serve_forever, daemon=True).start()
worker = None
client = None
stream = None
seq = 0
checks = 0


def check(condition, message):
    global checks
    assert condition, message
    checks += 1


def send(method, *args):
    global seq
    seq += 1
    stream.write((json.dumps({'id': str(seq), 'method': method, 'args': args}) + '\n').encode())
    stream.flush()
    return str(seq)


def receive():
    while True:
        line = stream.readline()
        assert line, 'worker disconnected'
        result = json.loads(line)
        if result.get('kind') != 'event':
            assert result['ok'], result
            return result['id'], result['result']


def rpc(method, *args):
    expected = send(method, *args)
    actual, result = receive()
    assert actual == expected, (actual, expected)
    return result


def save(account='alice', password='mock-password'):
    check(rpc('save_zentao_config', 'http://127.0.0.1:8011', account, password)['ok'], 'save config')


def chunk(kind, data):
    return struct.pack('>I', len(data)) + kind + data + struct.pack('>I', zlib.crc32(kind + data))


png = (b'\x89PNG\r\n\x1a\n' + chunk(b'IHDR', struct.pack('>IIBBBBB', 8, 8, 8, 2, 0, 0, 0)) +
       chunk(b'IDAT', zlib.compress((b'\0' + b'\xff\0\0' * 8) * 8)) + chunk(b'IEND', b''))
image = 'data:image/png;base64,' + base64.b64encode(png).decode()


def screenshot_args():
    staged = rpc('stage_submission_image', image, f'shot-{seq}.png')
    return (staged['item']['path'], 'mock-product', 'Visible evidence only', '', [])


def submissions():
    return [r for r in requests if r[0] in ('SUBMIT', 'CONFIRM')]


try:
    worker = subprocess.Popen(
        ['dotnet', str(repo / 'macos-worker/bin/Debug/net8.0/DeskFlowWorker.dll'), '--socket', str(root / 'worker.sock')],
        env={**os.environ, 'DESKFLOW_DATA_DIR': str(root)}, stdout=subprocess.DEVNULL,
        stderr=(root / 'stderr.log').open('wb'))
    for _ in range(100):
        if (root / 'worker.sock').exists():
            break
        if worker.poll() is not None:
            raise RuntimeError((root / 'stderr.log').read_text())
        time.sleep(.1)
    client = socket.socket(socket.AF_UNIX)
    client.settimeout(45)
    client.connect(str(root / 'worker.sock'))
    stream = client.makefile('rwb')
    rpc('save_config', {'analysis_endpoint_mode': 'local', 'submission_echo': False})
    check(rpc('get_config')['analysis_endpoint_mode'] == 'local', 'local-only endpoint')
    save()
    # Saving credentials alone must suffice; no UI reconnect dependency or cached token.
    result = rpc('submit_screenshot_ai_analysis', *screenshot_args())
    check(result['ok'], 'freshly saved account must submit')
    fields = submissions()[-1][2]
    check(fields['token'][0].startswith(b'token-for-alice-'), 'submitter comes from authenticated alice')
    check(fields['echo'] == [b'false'] and fields['submissionSource'] == [b'ai_one_click'], 'one-click mode preserved')
    check(set(fields) == {'submissionId', 'submissionSource', 'echo', 'token', 'prompt', 'files[]', 'categories[]', 'attachmentRoles[]'},
          'no invented identity fields or assignedTo override')
    check(fields['attachmentRoles[]'] == [b'defect_screenshot'], 'screenshot role preserved')
    check(result['analysis']['assignedTo'] == 'developer', 'assignee distinct from submitter')
    sid = result.get('submissionId') or result['submission_id']
    check('token-for-' not in json.dumps(result), 'token not exposed in RPC result')
    print('PASS screenshot RPC authenticates saved account; unchanged multipart and assignee', flush=True)

    for mode in ('failed', 'http-error-token', 'bad-token', 'redirect'):
        login_mode = mode
        before = len(submissions())
        result = rpc('submit_screenshot_ai_analysis', *screenshot_args())
        check(not result['ok'] and len(submissions()) == before, f'{mode}: no cached-token fallback/upload')
    check(not any(r[1] == '/redirect-target' for r in requests), 'credential redirect never followed')
    print('PASS login failures, HTTP error with token, malformed token, redirects fail closed', flush=True)

    login_mode = 'ok'
    save(password='changed-password')
    check('token_protected' not in json.loads((root / 'zentao_config.json').read_text()), 'password change invalidates cached token')
    save('bob')
    result = rpc('submit_screenshot_ai_analysis', *screenshot_args())
    check(result['ok'] and submissions()[-1][2]['token'][0].startswith(b'token-for-bob-'), 'account switch submits as bob')
    rpc('save_config', {'submission_echo': True})
    check(rpc('get_config')['submission_echo'], 'echo on')
    result = rpc('submit_screenshot_ai_analysis', *screenshot_args())
    check(result['ok'] and submissions()[-1][2]['echo'] == [b'true'], 'echo mode preserves identity')
    print('PASS password/account switch and both echo modes', flush=True)

    for method in ('submit_screenshot_ai_analysis', 'reconnect_zentao_session'):
        args = screenshot_args() if method.startswith('submit_') else ()
        login_mode = 'blocked'
        login_started.clear()
        login_release.clear()
        before = len(submissions())
        request_id = send(method, *args)
        check(login_started.wait(10), 'mock login blocked')
        # Worker handles independent RPCs while authentication is pending.
        save('alice', 'concurrently-changed-password')
        login_release.set()
        actual, result = receive()
        check(actual == request_id and not result['ok'], 'changed credentials reject in-flight identity')
        check(len(submissions()) == before, 'race must not upload')
        check('token_protected' not in json.loads((root / 'zentao_config.json').read_text()), 'race must not persist old token')
        login_mode = 'ok'
        save('bob')
    print('PASS submit/reconnect races reject changed credentials', flush=True)

    login_mode = 'failed'
    before = len(submissions())
    for method in ('submit_android_monitor_ai_analysis', 'submit_android_log_record_ai_analysis', 'submit_ios_log_ai_analysis'):
        result = rpc(method, 'missing-source')
        check(not result['ok'] and '提交人' in result['message'], method + ' identity gate')
    result = rpc('confirm_android_monitor_analysis', sid, 'create_bug', 'confirm-failed', 1, '', 'http://127.0.0.1:8011/submissions')
    check(not result['ok'] and len(submissions()) == before, 'create_bug requires authenticated submitter')
    logins_before = login_count
    result = rpc('confirm_android_monitor_analysis', sid, 'reanalyze', 'reanalyze-ok', 1, 'More evidence', 'http://127.0.0.1:8011/submissions')
    check(result['ok'] and login_count == logins_before and 'token' not in submissions()[-1][2], 'reanalyze keeps existing token-free protocol')
    login_mode = 'fallback'
    result = rpc('confirm_android_monitor_analysis', sid, 'create_bug', 'confirm-ok', 1, '', 'http://127.0.0.1:8011/submissions')
    check(result['ok'] and submissions()[-1][2]['token'].startswith('token-for-bob-'), 'v1 fallback and confirm identity')
    check(any(r[1] == '/api.php/v1/tokens' for r in requests), 'existing v1 API used')
    print('PASS log-route gates, create_bug identity, reanalyze and v1 fallback', flush=True)

    login_mode = 'ok'
    redirect_task = rpc('submit_screenshot_ai_analysis', *screenshot_args())
    check(redirect_task['ok'], 'independent task for confirm redirect')
    redirect_sid = redirect_task.get('submissionId') or redirect_task['submission_id']
    submission_redirect = True
    result = rpc('submit_screenshot_ai_analysis', *screenshot_args())
    check(not result['ok'], 'submission redirect rejected')
    result = rpc('confirm_android_monitor_analysis', redirect_sid, 'create_bug', 'redirect-confirm', 1, '', 'http://127.0.0.1:8011/submissions')
    check(not result['ok'], 'confirm redirect rejected')
    check(not any(r[1] == '/redirect-target' for r in requests), 'authenticated POST never redirected')
    print(f'PASS {checks} identity assertions; all HTTP writes captured by loopback mocks', flush=True)
finally:
    login_release.set()
    if stream:
        stream.close()
    if client:
        client.close()
    if worker and worker.poll() is None:
        worker.send_signal(signal.SIGTERM)
        try:
            worker.wait(timeout=15)
        except subprocess.TimeoutExpired:
            worker.kill()
            worker.wait()
    server.shutdown()
    server.server_close()
    account = hashlib.sha256(str(root / 'zentao_config.json').encode()).hexdigest().upper()
    subprocess.run(['/usr/bin/security', 'delete-generic-password', '-s', 'com.deskflow.zentao', '-a', account],
                   stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    print('Artifacts:', root, flush=True)
