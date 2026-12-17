import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdir, mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { join, resolve } from 'node:path';

assert.ok(process.argv[2], 'Pass the directory containing the stable package and Version.json');
const packageDirectory = resolve(process.argv[2]);
const { latestVersion: version } = JSON.parse(await readFile(join(packageDirectory, 'Version.json'), 'utf8'));
const tag = `v${version}`;
const releasePath = '/repos/test/Iris/releases';
const uploads = [];
const assets = new Map();
let release;
let attempts = 0;
let corruptResponse = false;
let publicWrites = 0;
const sha256 = (bytes) => `sha256:${createHash('sha256').update(bytes).digest('hex')}`;
const server = createServer(async (request, response) => {
  const url = new URL(request.url, 'http://localhost');
  const body = [];
  for await (const chunk of request) body.push(chunk);
  const bytes = Buffer.concat(body);
  const send = (status, value) => {
    response.writeHead(status, { 'Content-Type': 'application/json' });
    response.end(JSON.stringify(value));
  };
  const { method } = request;
  if (method !== 'GET' && release?.draft === false) publicWrites++;
  if (method === 'GET' && url.pathname === `${releasePath}/tags/${tag}`) {
    return release?.draft === false ? send(200, release) : send(404, {});
  }
  if (method === 'GET' && url.pathname === releasePath) return send(200, release ? [release] : []);
  if (method === 'POST' && url.pathname === releasePath) {
    if (release) return send(422, { message: 'duplicate release' });
    release = { ...JSON.parse(bytes), id: 1, upload_url: `${base}/upload{?name,label}` };
    return send(201, release);
  }
  if (method === 'GET' && url.pathname === `${releasePath}/1/assets`) return send(200, [...assets.values()]);
  if (method === 'POST' && url.pathname === '/upload') {
    const name = url.searchParams.get('name');
    uploads.push(name);
    const asset = { id: ++attempts, name, state: 'uploaded', size: bytes.length, digest: sha256(bytes) };
    if (attempts === 2) {
      assets.set(name, { ...asset, state: 'starter', size: 0, digest: null });
      return send(502, { message: 'simulated upload failure' });
    }
    assets.set(name, asset);
    return send(201, corruptResponse ? { ...asset, digest: null } : asset);
  }
  if (method === 'DELETE' && url.pathname.startsWith(`${releasePath}/assets/`)) {
    for (const [name, asset] of assets) if (url.pathname.endsWith(`/${asset.id}`)) assets.delete(name);
    return send(200, {});
  }
  if (method === 'PATCH' && url.pathname === `${releasePath}/1`) {
    const update = JSON.parse(bytes);
    if (update.draft !== false || update.make_latest !== 'true' || assets.size !== 5) {
      return send(422, { message: 'publication before all five assets were uploaded' });
    }
    release = { ...release, ...update };
    return send(200, release);
  }
  return send(404, {});
});

await new Promise((done) => server.listen(0, '127.0.0.1', done));
const base = `http://127.0.0.1:${server.address().port}`;
try {
  await mkdir('.tmp', { recursive: true });
  const dir = await mkdtemp(resolve('.tmp', 'publish-test-'));
  const configPath = join(dir, 'github.json');
  const config = JSON.parse(await readFile('github-release.json', 'utf8'));
  await writeFile(configPath, JSON.stringify({
    ...config, artifactDirectory: packageDirectory, repository: 'test/Iris', githubApiUrl: base,
    envFile: '.tmp/nonexistent-mock-github.env', tokenEnvironmentVariable: 'IRIS_GITHUB_MOCK_TOKEN',
  }));
  async function publish(...flags) {
    const child = spawn(process.env.IRIS_TEST_POWERSHELL || 'pwsh.exe', [
      '-NoProfile', '-File', resolve('scripts/publish-github-release.ps1'),
      '-Config', configPath, '-Version', version, ...flags,
    ], { env: { ...process.env, IRIS_GITHUB_MOCK_TOKEN: 'fixture' }, timeout: 60_000 });
    let output = '';
    child.stdout.on('data', (chunk) => { output += chunk; });
    child.stderr.on('data', (chunk) => { output += chunk; });
    const code = await new Promise((done, fail) => { child.on('close', done); child.on('error', fail); });
    return { code, output };
  }
  let result = await publish();
  assert.notEqual(result.code, 0);
  assert.match(result.output, /HTTP 502/);
  assert.equal(release.draft, true);
  assert.equal(assets.get(uploads[0]).state, 'uploaded');
  assert.equal(assets.get(uploads[1]).state, 'starter');

  corruptResponse = true;
  result = await publish();
  assert.notEqual(result.code, 0);
  assert.match(result.output, /unexpected name, state, size, or SHA-256/);
  assert.equal(release.draft, true);
  assert.equal(uploads[1], uploads[2]);

  corruptResponse = false;
  result = await publish();
  assert.equal(result.code, 0, result.output);
  assert.equal(release.draft, false);
  assert.equal(release.make_latest, 'true');
  assert.equal(uploads.filter((name) => name === uploads[0]).length, 1);
  assert.match(result.output, /Already uploaded/);

  result = await publish();
  assert.equal(result.code, 0, result.output);
  assert.match(result.output, /Already published with identical assets/);
  assets.get(uploads[0]).digest = `sha256:${'0'.repeat(64)}`;
  result = await publish('-Force');
  assert.notEqual(result.code, 0);
  assert.match(result.output, /use a new version(?:\r?\n\s*\|)?\s+number/);
  assert.equal(publicWrites, 0);
  console.log('PASS: draft recovery, strict upload verification, latest publication, and immutable stable reruns');
} finally {
  server.close();
}
