#!/usr/bin/env python3
"""Isolated submission integration test. All HTTP writes go to loopback stubs, never real tickets.
Uses a disposable Keychain item, deleted in finally. --device records a real short Android session.
"""
import argparse, base64, email, email.policy, hashlib, http.server, json, os, pathlib, signal, socket, struct, subprocess, tempfile, threading, time, urllib.request, urllib.error, zlib
parser = argparse.ArgumentParser()
parser.add_argument('--device')
args = parser.parse_args()
repo = pathlib.Path(__file__).resolve().parents[2]
root = pathlib.Path(tempfile.mkdtemp(prefix='deskflow-submission-'))
requests = []
class Stub(http.server.BaseHTTPRequestHandler):
    def log_message(self, *_): pass
    def reply(self, value, code=200):
        data = json.dumps(value).encode(); self.send_response(code); self.send_header('Content-Type','application/json'); self.send_header('Content-Length',str(len(data))); self.end_headers(); self.wfile.write(data)
    def do_GET(self):
        if self.path.startswith('/api.php/'):
            assert self.headers.get('Token') == 'test-token'
            self.reply({'users':[{'account':'smoke','realname':'Local Test'}]})
        else:
            if self.path.endswith('/slow'): time.sleep(2)
            self.reply({'submissionId':self.path.split('/')[-1], 'status':'awaiting_confirmation','analysisRevision':1})
    def do_POST(self):
        body = self.rfile.read(int(self.headers['Content-Length']))
        if self.path.startswith('/api.php/'):
            assert json.loads(body) == {'account':'smoke','password':'isolated-test-password'}
            self.reply({'token':'test-token'})
        elif self.path.endswith('/confirm'):
            data = json.loads(body); requests.append(data)
            self.reply({'submissionId':self.path.split('/')[-2], 'status':'submitted','analysisRevision':1})
        else:
            message = email.message_from_bytes(('Content-Type: '+self.headers['Content-Type']+'\r\nMIME-Version: 1.0\r\n\r\n').encode()+body, policy=email.policy.default)
            fields = {}
            for part in message.iter_parts():
                name = part.get_param('name',header='content-disposition')
                fields.setdefault(name, []).append(part.get_payload(decode=True))
            requests.append(fields)
            assert fields['token'] == [b'test-token']
            roles = [v.decode() for v in fields['attachmentRoles[]']]
            assert 'defect_screenshot' in roles, roles
            if 'source_log' in roles: assert 'reference_image' in roles, roles
            assert len(fields['files[]']) == len(roles) == len(fields['categories[]'])
            for idx, role in enumerate(roles):
                if role == 'defect_recording':
                    video = root/'uploaded.mp4'; video.write_bytes(fields['files[]'][idx])
                    probe = json.loads(subprocess.check_output(['/opt/homebrew/bin/ffprobe','-v','error','-show_format','-of','json',str(video)]))
                    assert float(probe['format']['duration']) > 0
            self.reply({'submissionId':fields['submissionId'][0].decode(),'status':'awaiting_confirmation','analysisRevision':1})
server = http.server.ThreadingHTTPServer(('127.0.0.1',8011),Stub)
threading.Thread(target=server.serve_forever,daemon=True).start()
worker = subprocess.Popen(['dotnet',str(repo/'macos-worker/bin/Debug/net8.0/DeskFlowWorker.dll'),'--socket',str(root/'worker.sock')],env={**os.environ,'DESKFLOW_DATA_DIR':str(root)},stdout=subprocess.DEVNULL,stderr=subprocess.PIPE)
seq=0

def send(method, *values):
    global seq
    seq+=1; stream.write((json.dumps({'id':str(seq),'method':method,'args':values})+'\n').encode()); stream.flush(); return str(seq)
def receive():
    while True:
        line=stream.readline(); assert line,'worker disconnected'
        result=json.loads(line)
        if result.get('kind') != 'event': return result

def rpc(method,*values,error=None):
    request_id=send(method,*values); result=receive(); assert result['id']==request_id,result
    if error: assert not result['ok'] and result['error_code']==error,result; return
    assert result['ok'],result
    return result['result']

def chunk(kind,data): return struct.pack('>I',len(data))+kind+data+struct.pack('>I',zlib.crc32(kind+data))
png=b'\x89PNG\r\n\x1a\n'+chunk(b'IHDR',struct.pack('>IIBBBBB',64,64,8,2,0,0,0))+chunk(b'IDAT',zlib.compress((b'\0'+b'\xff\0\0'*64)*64))+chunk(b'IEND',b'')
image='data:image/png;base64,'+base64.b64encode(png).decode()
try:
    for _ in range(100):
        if (root/'worker.sock').exists(): break
        if worker.poll() is not None: raise RuntimeError(worker.stderr.read().decode())
        time.sleep(.1)
    client=socket.socket(socket.AF_UNIX); client.settimeout(90); client.connect(str(root/'worker.sock')); stream=client.makefile('rwb')
    rpc('save_config',{'analysis_endpoint_mode':'local','submission_echo':False,'submission_recording_radius_seconds':5,'ai_prompt_templates':[{'id':'test','name':'Test','prompt':'Describe only visible evidence'}]})
    rpc('save_config',{'analysis_endpoint_mode':'bogus'},error='INVALID_SETTING')
    rpc('save_config',{'submission_recording_radius_seconds':7},error='INVALID_SETTING')
    rpc('save_config',{'submission_echo':'false'},error='INVALID_SETTING')
    assert rpc('get_config')['analysis_endpoint_mode']=='local'
    saved=rpc('save_zentao_config','http://127.0.0.1:8011','smoke','isolated-test-password'); assert saved['ok'],saved
    assert rpc('get_zentao_config')['password']=='isolated-test-password'
    disk=(root/'zentao_config.json').read_text(); assert 'isolated-test-password' not in disk and 'mac-v1:' in disk
    result=rpc('reconnect_zentao_session'); assert result.get('status')=='online',result
    assert rpc('check_zentao_session')['status']=='online'
    assert 'test-token' not in (root/'zentao_config.json').read_text()
    print('PASS config validation, Keychain encrypted password/token, local login and session check',flush=True)
    rpc('stage_submission_image','data:image/png;base64,eA==','invalid.png',error='INVALID_IMAGE')
    result=rpc('stage_submission_image',image,'sample.png'); assert result['ok'],result; item=result['item']
    assert rpc('get_submission_image_data',item['path'])['data']==image
    req=urllib.request.Request(item['preview_data'],headers={'Range':'bytes=0-7'})
    with urllib.request.urlopen(req) as response:
        assert response.status==206 and response.read()==png[:8] and response.headers['Access-Control-Allow-Origin']=='*'
    with urllib.request.urlopen(urllib.request.Request(item['preview_data'],method='HEAD')) as response: assert int(response.headers['Content-Length'])==len(png)
    try: urllib.request.urlopen(urllib.request.Request(item['preview_data'],headers={'Range':'bytes=999999-'})); assert False
    except urllib.error.HTTPError as e: assert e.code==416
    rpc('get_submission_image_data',str(root/'config.json'),error='INVALID_IMAGE')
    print('PASS actual PNG staging, range/HEAD/CORS and invalid image/path rejection',flush=True)
    result=rpc('submit_screenshot_ai_analysis',item['path'],'smoke','Only evidence','test',[]); assert result['ok'],result
    assert requests[-1]['echo']==[b'false']
    sid=result.get('submissionId') or result['submission_id']
    assert rpc('get_android_monitor_analysis',sid)['ok']
    confirmed=rpc('confirm_android_monitor_analysis',sid,'create_bug','request-test',1,'','http://127.0.0.1:8011/submissions',['Step'],'Actual','Expected'); assert confirmed['ok'],confirmed
    assert requests[-1]['token']=='test-token' and requests[-1]['editedSteps']==['Step']
    slow=send('get_android_monitor_analysis','slow'); started=time.monotonic(); local=send('get_config'); response=receive()
    assert response['id']==local and time.monotonic()-started<1.5,response
    assert receive()['id']==slow
    print('PASS screenshot multipart, polling, edited confirmation payload and responsive IPC during slow HTTP',flush=True)
    if args.device:
        result=rpc('start_android_monitor',args.device,'Pixel smoke',[]); assert result['ok'],result
        time.sleep(6)
        assert rpc('get_device_tool_state')['monitor']['active']
        result=rpc('stop_android_monitor'); assert result['ok'],result
        (root/'stopped.json').write_text(json.dumps(result,ensure_ascii=False,indent=2))
        sid=result['session_id']; segments=result.get('preview_segments',[]); assert segments,result
        with urllib.request.urlopen(urllib.request.Request(segments[0]['url'],headers={'Range':'bytes=0-1023'})) as response: assert response.status==206 and len(response.read())==1024
        assert rpc('confirm_android_monitor_bug',sid)['ok']
        result=rpc('submit_android_monitor_ai_analysis',sid,3,5,'smoke','Only evidence','test','',[],''); assert result['ok'],result
        roles=requests[-1]['attachmentRoles[]']; assert b'defect_recording' in roles and b'source_log' in roles,roles
        print('PASS real Android monitor/log/video preview and uploaded playable defect clip',flush=True)
    worker.send_signal(signal.SIGTERM); worker.wait(timeout=15); assert worker.returncode==0
    print('PASS graceful worker shutdown',flush=True)
finally:
    if worker.poll() is None: worker.send_signal(signal.SIGTERM)
    try: worker.wait(timeout=15)
    except subprocess.TimeoutExpired: worker.kill(); worker.wait()
    server.shutdown(); server.server_close()
    # Remove only this test's generated master-key item; never touch application credentials.
    account=hashlib.sha256(str(root/'zentao_config.json').encode()).hexdigest().upper()
    subprocess.run(['/usr/bin/security','delete-generic-password','-s','com.deskflow.zentao','-a',account],stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL)
    print('Artifacts:',root,flush=True)
