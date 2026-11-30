"""Register installed WDA using Xcode's UseDestinationArtifacts contract."""
import argparse
import json
import os
from pathlib import Path
import plistlib
import re

parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument('--udid', required=True)
parser.add_argument('--xctestrun', type=Path, required=True, help='Existing signed build test configuration')
parser.add_argument('--directory', type=Path, default=Path.home() / 'Library/Application Support/DeskFlow/WDA')
args = parser.parse_args()
if not re.fullmatch(r'[A-Za-z0-9-]{8,80}', args.udid):
    parser.error('Invalid device UDID')
with args.xctestrun.open('rb') as source:
    config = plistlib.load(source)
runner = config.get('WebDriverAgentRunner')
if not isinstance(runner, dict) or not runner.get('TestHostBundleIdentifier'):
    parser.error('Expected existing WebDriverAgentRunner xctestrun configuration')
bundle = runner['TestHostBundleIdentifier']
runner['UseDestinationArtifacts'] = True
runner['TestBundleDestinationRelativePath'] = '__TESTHOST__/PlugIns/WebDriverAgentRunner.xctest'
runner['UITargetAppBundleIdentifier'] = runner.get('UITargetAppBundleIdentifier', 'com.apple.springboard')
for key in ('TestBundlePath', 'TestHostPath', 'UITargetAppPath', 'DependentProductPaths'):
    runner.pop(key, None)
# Do not carry paths to developer temporary builds into the runtime configuration.
for field in ('EnvironmentVariables', 'TestingEnvironmentVariables'):
    variables = runner.get(field, {})
    if any('__TESTROOT__' in str(v) or '/.runtime/' in str(v) for v in variables.values()):
        parser.error(f'{field} references local build paths; provide a portable xctestrun')
runner.setdefault('EnvironmentVariables', {}).update({'USE_PORT': '8100', 'MJPEG_SERVER_PORT': '9100'})
args.directory.mkdir(parents=True, exist_ok=True)
target = args.directory / f'{args.udid}.xctestrun'
temporary = target.with_suffix('.tmp')
with temporary.open('wb') as output:
    plistlib.dump(config, output)
os.replace(temporary, target)
registry = args.directory / 'devices.json'
entries = json.loads(registry.read_text()) if registry.exists() else {}
entries[args.udid] = {'xctestrun': str(target.resolve()), 'bundle_id': bundle}
temporary = registry.with_suffix('.tmp')
temporary.write_text(json.dumps(entries, indent=2) + '\n')
os.replace(temporary, registry)
print(f'Registered installed Runner {bundle}\nDevice: {args.udid}\nConfiguration: {target}')
print('No build, signing, certificate changes or installation performed.')
