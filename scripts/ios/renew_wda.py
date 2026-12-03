"""Renew an already registered iPhone's WDA with its local Xcode signing setup."""
import argparse
from datetime import datetime, timezone
import fcntl
import json
from pathlib import Path
import plistlib
import re
import subprocess
import sys
import tempfile


WDA_DIRECTORY = Path.home() / 'Library/Application Support/DeskFlow/WDA'
RUNNER_APP = 'WebDriverAgentRunner-Runner.app'


def read_profile(app, bundle, udid):
    profile_path = app / 'embedded.mobileprovision'
    decoded = subprocess.check_output([
        '/usr/bin/openssl', 'cms', '-verify', '-inform', 'DER', '-noverify', '-in', str(profile_path),
    ])
    profile = plistlib.loads(decoded)
    with (app / 'Info.plist').open('rb') as info:
        if plistlib.load(info)['CFBundleIdentifier'] != bundle:
            raise ValueError('安装包的 Bundle ID 与已注册的 WDA Runner 不一致')
    if not any(device.lower() == udid.lower() for device in profile.get('ProvisionedDevices', [])):
        raise ValueError('新的 WDA 签名描述文件未包含这台 iPhone')
    expiry = profile['ExpirationDate'].replace(tzinfo=timezone.utc)
    if expiry <= datetime.now(timezone.utc):
        raise ValueError('Xcode 仍使用已过期的描述文件，请检查 Xcode 账号及自动签名设置')
    return profile, expiry


def renew(args):
    serial = args.udid
    with (WDA_DIRECTORY / 'devices.json').open() as registry:
        device = json.load(registry)[serial]
    bundle = device['bundle_id']
    state_path = WDA_DIRECTORY / f'{serial}.signing.json'
    previous = json.loads(state_path.read_text()) if state_path.exists() else {}
    project = args.project or previous.get('project')
    team = args.team or previous.get('team')
    if not project or not team or not Path(project).is_dir() or not re.fullmatch(r'[A-Z0-9]{10}', team):
        raise ValueError('请先使用 Xcode 配置 WDA 工程和开发团队，再运行 renew_wda.py 注册签名配置')
    project = str(Path(project).resolve())
    if not bundle.endswith('.xctrunner'):
        raise ValueError('已注册的 WDA Runner Bundle ID 缺少 .xctrunner 后缀')
    with tempfile.TemporaryDirectory(prefix=f'build-{serial}-', dir=WDA_DIRECTORY) as derived:
        if args.built_runner:
            app = args.built_runner.resolve()
        else:
            subprocess.run([
                '/usr/bin/xcodebuild', '-project', project, '-scheme', 'WebDriverAgentRunner',
                '-configuration', 'Debug', '-destination', f'platform=iOS,id={serial}',
                '-derivedDataPath', derived, '-allowProvisioningUpdates',
                f'DEVELOPMENT_TEAM={team}', f'PRODUCT_BUNDLE_IDENTIFIER={bundle.removesuffix(".xctrunner")}',
                'CODE_SIGN_IDENTITY=Apple Development', 'CODE_SIGN_STYLE=Automatic', 'build-for-testing',
            ], check=True)
            app = Path(derived) / 'Build/Products/Debug-iphoneos' / RUNNER_APP
        profile, expiry = read_profile(app, bundle, serial)
        if team not in profile.get('TeamIdentifier', []):
            raise ValueError('新签名的开发团队与所选 Xcode 团队不一致')
        if previous.get('bundle_id') == bundle and expiry.timestamp() <= previous.get('expires_at', 0):
            raise ValueError('Xcode 返回的描述文件未延长有效期，当前安装仍可使用至原到期时间。请稍后重试或在 Xcode 中更新描述文件')
        staged = Path(derived) / state_path.name
        staged.write_text(json.dumps({
            'bundle_id': bundle, 'project': project, 'team': team, 'expires_at': expiry.timestamp(),
        }) + '\n')
        subprocess.run([
            '/usr/bin/xcrun', 'devicectl', 'device', 'install', 'app', '--device', serial, str(app),
        ], check=True)
        staged.replace(state_path)
    print(f'WDA Runner 已安装，有效期至 {expiry.astimezone().isoformat(timespec="seconds")}', flush=True)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--udid', required=True)
    parser.add_argument('--project', metavar='PATH', help='Local WebDriverAgent.xcodeproj')
    parser.add_argument('--team', help='Existing Xcode development team ID')
    parser.add_argument('--built-runner', type=Path, help='Install an already built and signed Runner')
    args = parser.parse_args()
    if not re.fullmatch(r'[A-Za-z0-9-]{8,80}', args.udid):
        parser.error('Invalid device UDID')
    try:
        with (WDA_DIRECTORY / f'{args.udid}.signing.lock').open('a') as lock:
            try:
                fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
            except BlockingIOError:
                raise ValueError('这台 iPhone 正在更新 WDA 签名') from None
            renew(args)
    except subprocess.CalledProcessError as error:
        command = Path(error.cmd[0]).name
        print(f'更新失败：{command} 退出码 {error.returncode}。请检查 Xcode 登录及手机连接，再查看签名更新日志', file=sys.stderr)
        return 1
    except (OSError, KeyError, ValueError) as error:
        print(f'更新失败：{error}', file=sys.stderr)
        return 1
    return 0


if __name__ == '__main__':
    sys.exit(main())
