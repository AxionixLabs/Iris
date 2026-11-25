#!/usr/bin/env python3
"""Isolated socket integration test; --device additionally captures a short Android video/log."""
import argparse, base64, json, os, pathlib, shutil, signal, socket, subprocess, tempfile, time, zlib, struct

parser = argparse.ArgumentParser()
parser.add_argument('--device')
parser.add_argument('--worker', default=str(pathlib.Path(__file__).resolve().parents[1] / 'bin/Debug/net8.0/DeskFlowWorker.dll'))
args = parser.parse_args()
root = pathlib.Path(tempfile.mkdtemp(prefix='deskflow-smoke-'))
socket_path = str(root / 'worker.sock')
if not args.device:
    (root / 'config.json').write_text(json.dumps({
        'hotkey': 'ctrl+shift+space',
        'screenshot_hotkey': 'ctrl+`',
        'clipboard_hotkey': 'ctrl+shift+v',
    }))
worker_env = {**os.environ, 'DESKFLOW_DATA_DIR': str(root)}
if not args.device:
    worker_env['PATH'] = '/usr/bin:/bin'
worker_command = [shutil.which('dotnet'), args.worker] if args.worker.endswith('.dll') else [args.worker]
worker = subprocess.Popen([*worker_command, '--socket', socket_path], env=worker_env, stdout=subprocess.DEVNULL, stderr=subprocess.PIPE)
events = []
seq = 0

def chunk(kind, data):
    return struct.pack('>I', len(data)) + kind + data + struct.pack('>I', zlib.crc32(kind + data))
def image(rgb):
    data = b'\x89PNG\r\n\x1a\n' + chunk(b'IHDR', struct.pack('>IIBBBBB', 1, 1, 8, 2, 0, 0, 0)) + chunk(b'IDAT', zlib.compress(b'\0' + rgb)) + chunk(b'IEND', b'')
    return 'data:image/png;base64,' + base64.b64encode(data).decode()

def rpc(method, *values, error=None):
    global seq
    seq += 1
    stream.write((json.dumps({'id': str(seq), 'method': method, 'args': list(values)})+'\n').encode()); stream.flush()
    while True:
        line = stream.readline()
        assert line, 'worker disconnected'
        response = json.loads(line)
        if response.get('kind') == 'event':
            events.append(response); continue
        assert response['id'] == str(seq), response
        if error:
            assert not response['ok'] and response['error_code'] == error, response
            return
        assert response['ok'], response
        return response['result']

try:
    for _ in range(100):
        if os.path.exists(socket_path): break
        if worker.poll() is not None: raise RuntimeError(worker.stderr.read().decode())
        time.sleep(.1)
    client = socket.socket(socket.AF_UNIX); client.settimeout(25); client.connect(socket_path)
    stream = client.makefile('rwb')
    if not args.device:
        tools = {tool['key']: tool for tool in rpc('get_environment_status')['tools']}
        ffmpeg_paths = [pathlib.Path(prefix) / 'ffmpeg' for prefix in ('/opt/homebrew/bin', '/usr/local/bin')]
        if any(path.is_file() for path in ffmpeg_paths):
            assert tools['ffmpeg']['available'] and pathlib.Path(tools['ffmpeg']['path']).is_file(), tools['ffmpeg']
            print('PASS FFmpeg discovery with Finder-style PATH', flush=True)
    config = rpc('get_config'); assert config['platform'] == 'macos' and config['current_version'] == '0.2.3'
    if not args.device:
        assert config['hotkey'] == 'cmd+shift+space'
        assert config['screenshot_hotkey'] == 'cmd+shift+2'
        assert config['clipboard_hotkey'] == 'cmd+shift+v'
        print('PASS macOS shortcut defaults migrate from Windows defaults', flush=True)
    config = rpc('save_config', {'theme':'light','theme_accent':'purple','clipboard_history_limit':20,'screenshot_output_dir':str(root/'exports')})
    assert config['theme'] == 'light'
    rpc('save_config', {'theme':'dark','unsupported_test':True}, error='UNSUPPORTED_SETTING')
    assert rpc('get_config')['theme'] == 'light'
    rpc('save_config', {'clipboard_history_limit':0}, error='INVALID_SETTING')
    assert json.loads((root/'config.json').read_text())['clipboard_history_limit'] == 20
    rpc('copy_clipboard_item', 'missing', error='HOST_REQUIRED')
    rpc('update_separate_screen_overlay', error='NOT_SUPPORTED')
    rpc('not_implemented', error='METHOD_NOT_FOUND')
    rpc('import_screenshot', 'data:image/png;base64,eA==', error='INVALID_IMAGE')
    original, annotated = image(b'\xff\0\0'), image(b'\0\xff\0')
    shot = rpc('import_screenshot', original); sid = shot['history_id']; assert shot['width'] == 1
    annotations = [{'type':'rect','x':0,'y':0,'w':1,'h':1,'color':'#000000'}]
    saved = rpc('save_screenshot', annotated, sid, annotations, {'x':0,'y':0,'w':1,'h':1})
    assert saved['ok'] and pathlib.Path(saved['path']).is_file()
    reopened = rpc('get_screenshot_history_item', sid)
    assert reopened['data'] == original and reopened['annotations'] == annotations
    assert rpc('get_screenshot_history')[0]['saved']
    rpc('mark_screenshot_copied', annotated, sid, annotations, None)
    assert rpc('get_screenshot_history')[0]['copied']
    rpc('delete_screenshot_history', sid); assert rpc('get_screenshot_history') == []
    assert pathlib.Path(saved['path']).exists(), 'history deletion must preserve exported copy'
    print('PASS configuration atomicity, unsupported RPCs, screenshot save/reopen/delete', flush=True)
    if args.device:
        devices = rpc('get_android_devices', '')['devices']
        assert any(d['serial'] == args.device for d in devices)
        rpc('start_android_log', args.device, 'bad;package', error='INVALID_PACKAGE')
        rpc('start_android_log', args.device, 'com.deskflow.nonexistent', error='APP_NOT_RUNNING')
        rpc('start_android_log', args.device, '')
        time.sleep(2)
        log = rpc('stop_android_log'); assert log['ok'] and pathlib.Path(log['path']).stat().st_size > 0
        print('PASS Android discovery and real log capture; package filtering errors verified', flush=True)
        result = rpc('start_android_recording', args.device); assert result['ok']
        assert rpc('get_device_tool_state')['recording']['active']
        time.sleep(3)
        result = rpc('stop_android_recording'); assert result['ok']
        assert not rpc('get_device_tool_state')['recording']['active']
        probe = json.loads(subprocess.check_output(['/opt/homebrew/bin/ffprobe','-v','error','-show_streams','-show_format','-of','json',result['path']]))
        video = next(s for s in probe['streams'] if s['codec_type']=='video')
        assert float(probe['format']['duration']) > 0 and int(video['nb_frames']) > 0
        print(f"PASS Android MP4: {video['width']}x{video['height']}, {video['nb_frames']} frames, {probe['format']['duration']} seconds", flush=True)
        rpc('start_android_screen_mirror', args.device)
        state = {}
        for _ in range(15):
            time.sleep(.4); state = rpc('get_android_screen_mirror_state', args.device)
            if state.get('ready') and any(e.get('event')=='device-screen-packet' for e in events): break
        assert state.get('ready'), state
        assert any(e.get('event')=='device-screen-packet' for e in events)
        rpc('stop_android_screen_mirror', args.device)
        print('PASS Android scrcpy stream ready and actual encoded packets received', flush=True)
    # Match AppKit's Process.terminate while the socket is still connected.
    worker.send_signal(signal.SIGTERM)
    worker.wait(timeout=10)
    assert worker.returncode == 0, 'SIGTERM must finish cleanup normally'
    print('PASS graceful SIGTERM shutdown with connected IPC client', flush=True)
    stream.close(); client.close()
finally:
    if worker.poll() is None: worker.send_signal(signal.SIGINT)
    try: worker.wait(timeout=10)
    except subprocess.TimeoutExpired: worker.kill(); worker.wait()
    print('Artifacts:', root, flush=True)
