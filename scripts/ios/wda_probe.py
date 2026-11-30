#!/usr/bin/env python3
"""Reproducible phase-one WDA setup; no DeskFlow runtime integration."""
import argparse
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys
import urllib.error
import urllib.request

ROOT = Path(__file__).resolve().parents[2]
SOURCE = ROOT / '.runtime/wda-source'
DERIVED = ROOT / '.runtime/wda-derived'
REVISION = '30aac069ecf7891fe1673482d3e962b181e714b5'
REPOSITORY = 'https://github.com/appium/WebDriverAgent.git'


def run(*args):
    subprocess.run([str(arg) for arg in args], check=True)


def require(value, name):
    if not value:
        raise ValueError(f'{name} is required; see --help')
    return value


def verify_source():
    actual = subprocess.check_output(
        ['git', '-C', str(SOURCE), 'rev-parse', 'HEAD'], text=True).strip()
    if actual != REVISION:
        raise ValueError(f'WDA revision mismatch: {actual}; expected {REVISION}')
    dirty = subprocess.check_output(
        ['git', '-C', str(SOURCE), 'status', '--porcelain'], text=True).strip()
    if dirty:
        raise ValueError('WDA checkout has changes; preserve/review them before building')


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('command', choices=['doctor', 'fetch', 'build', 'run', 'proxy', 'status'])
    parser.add_argument('--udid', default=os.environ.get('DESKFLOW_WDA_UDID'))
    parser.add_argument('--team', default=os.environ.get('DESKFLOW_WDA_TEAM'))
    parser.add_argument('--bundle-id', default=os.environ.get('DESKFLOW_WDA_BUNDLE_ID'))
    parser.add_argument('--port', type=int, default=18100)
    parser.add_argument('--mjpeg-port', type=int, default=19100)
    args = parser.parse_args()
    if not all(1 <= p <= 65535 for p in [args.port, args.mjpeg_port]):
        raise ValueError('Ports must be between 1 and 65535')
    if args.port == args.mjpeg_port:
        raise ValueError('WDA and MJPEG ports must differ')

    if args.command == 'doctor':
        for command in [('xcodebuild', '-version'),
                        ('security', 'find-identity', '-v', '-p', 'codesigning'),
                        ('xcrun', 'devicectl', 'list', 'devices', '--timeout', '20'),
                        ('idevice_id', '-l')]:
            run(*command)
        if args.udid:
            run('idevicepair', '-u', args.udid, 'validate')
            run('ideviceinfo', '-u', args.udid, '-q', 'com.apple.security.mac.amfi',
                '-k', 'DeveloperModeStatus')
        if not shutil.which('iproxy'):
            raise ValueError('Install libusbmuxd (iproxy) before USB forwarding')
    elif args.command == 'fetch':
        SOURCE.parent.mkdir(parents=True, exist_ok=True)
        if not SOURCE.exists():
            run('git', 'init', SOURCE)
            run('git', '-C', SOURCE, 'remote', 'add', 'origin', REPOSITORY)
            run('git', '-C', SOURCE, 'fetch', '--depth', '1', 'origin', REVISION)
            run('git', '-C', SOURCE, 'checkout', '--detach', REVISION)
        verify_source()
        print(f'WDA source verified at {REVISION}')
    elif args.command in ('build', 'run'):
        verify_source()
        udid = require(args.udid, '--udid / DESKFLOW_WDA_UDID')
        common = ['xcodebuild', '-project', SOURCE / 'WebDriverAgent.xcodeproj',
                  '-scheme', 'WebDriverAgentRunner', '-configuration', 'Debug',
                  '-destination', f'id={udid}', '-derivedDataPath', DERIVED]
        if args.command == 'build':
            team = require(args.team, '--team / DESKFLOW_WDA_TEAM')
            bundle = require(args.bundle_id, '--bundle-id / DESKFLOW_WDA_BUNDLE_ID')
            run(*common, '-allowProvisioningUpdates', '-allowProvisioningDeviceRegistration',
                f'DEVELOPMENT_TEAM={team}', f'PRODUCT_BUNDLE_IDENTIFIER={bundle}',
                'CODE_SIGN_IDENTITY=Apple Development', 'build-for-testing')
        else:
            if not list((DERIVED / 'Build/Products').glob('*.xctestrun')):
                raise ValueError('No built runner found; execute build first')
            run(*common, '-only-testing:WebDriverAgentRunner/UITestingUITests/testRunner',
                'test-without-building')
    elif args.command == 'proxy':
        # Explicit --local prevents silently selecting a Wi-Fi device.
        run('iproxy', '--udid', require(args.udid, '--udid / DESKFLOW_WDA_UDID'),
            '--local', '--source', '127.0.0.1', f'{args.port}:8100', f'{args.mjpeg_port}:9100')
    elif args.command == 'status':
        # Ignore environment proxies: WDA is a local USB-forwarded service.
        opener = urllib.request.build_opener(urllib.request.ProxyHandler({}))
        with opener.open(f'http://127.0.0.1:{args.port}/status', timeout=5) as response:
            payload = json.load(response)
        print(json.dumps(payload, ensure_ascii=False, indent=2))
        value = payload.get('value')
        if not isinstance(value, dict) or value.get('error') or value.get('ready') is not True:
            raise ValueError('WDA did not report ready=true; this is not input success')


if __name__ == '__main__':
    try:
        main()
    except (ValueError, OSError, subprocess.CalledProcessError, urllib.error.URLError) as error:
        print(f'WDA probe failed: {error}', file=sys.stderr)
        sys.exit(1)
    except KeyboardInterrupt:
        sys.exit(130)
