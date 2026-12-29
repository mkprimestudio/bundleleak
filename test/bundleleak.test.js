'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { parseEnvFile, isPlaceholder, mask, scan, main } = require('../bin/bundleleak.js');

function fixture(env, files) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bundleleak-'));
  if (env) fs.writeFileSync(path.join(dir, '.env'), env);
  for (const [rel, content] of Object.entries(files)) {
    const full = path.join(dir, rel);
    fs.mkdirSync(path.dirname(full), { recursive: true });
    fs.writeFileSync(full, content);
  }
  return dir;
}

test('parses quotes, comments and export prefixes', () => {
  const entries = parseEnvFile('# comment\nAPI_KEY="abc12345"\nexport DB_URL=postgres://x\nEMPTY=\nnovalue\n');
  assert.deepStrictEqual(entries, [
    { key: 'API_KEY', value: 'abc12345' },
    { key: 'DB_URL', value: 'postgres://x' }
  ]);
});

test('skips placeholders but keeps real looking values', () => {
  assert.strictEqual(isPlaceholder('changeme'), true);
  assert.strictEqual(isPlaceholder('your-key-here'), true);
  assert.strictEqual(isPlaceholder('<token>'), true);
  assert.strictEqual(isPlaceholder('xxxxxxx'), true);
  assert.strictEqual(isPlaceholder('aaaaaaaa'), true);
  assert.strictEqual(isPlaceholder('true'), true);
  assert.strictEqual(isPlaceholder('sk_live_9f8a7b6c5d4e'), false);
});

test('masks without revealing the middle', () => {
  assert.strictEqual(mask('supersecretvalue'), 'supe…ue');
  assert.strictEqual(mask('abc123'), 'a…');
});

test('finds a leaked value in the build output', () => {
  const dir = fixture('STRIPE=sk_live_9f8a7b6c5d4e\nPORT=8080\n', {
    'dist/assets/app.js': 'const k = "sk_live_9f8a7b6c5d4e";\n',
    'dist/index.html': '<html></html>\n'
  });
  const result = scan({ cwd: dir, minLength: 8 });
  assert.strictEqual(result.hits.length, 1);
  assert.strictEqual(result.hits[0].key, 'STRIPE');
  assert.strictEqual(result.hits[0].file, path.join('dist', 'assets', 'app.js'));
  assert.strictEqual(result.hits[0].line, 1);
  assert.ok(!JSON.stringify(result).includes('sk_live_9f8a7b6c5d4e'), 'the raw value must never be in the report');
});

test('reports the line a value sits on', () => {
  const dir = fixture('TOKEN=abcdef123456\n', {
    'build/main.js': 'line one\nline two\nconst t = "abcdef123456";\n'
  });
  const result = scan({ cwd: dir, minLength: 8 });
  assert.strictEqual(result.hits[0].line, 3);
});

test('ignores short values, placeholders and binary files', () => {
  const dir = fixture('SHORT=abc\nPLACE=changeme\nREAL=abcdef123456\n', {
    'dist/binary.bin': Buffer.from([0, 1, 2, 3, 97, 98, 99, 100, 101, 102, 49, 50, 51, 52, 53, 54]),
    'dist/app.js': 'const x = "abcdef123456";\n'
  });
  const result = scan({ cwd: dir, minLength: 8 });
  assert.strictEqual(result.secrets, 1);
  assert.strictEqual(result.hits.length, 1);
});

test('flags an env file that ended up in the output', () => {
  const dir = fixture('KEY=abcdef123456\n', { 'dist/.env': 'KEY=abcdef123456\n' });
  const result = scan({ cwd: dir, minLength: 8 });
  assert.deepStrictEqual(result.envInDist, [path.join('dist', '.env')]);
});

test('clean build exits 0, leak exits 1', () => {
  const clean = fixture('KEY=abcdef123456\n', { 'dist/app.js': 'console.log(1);\n' });
  assert.strictEqual(main(['--dir', 'dist', '--env', '.env', '--json']), 0);
  const leaky = fixture('KEY=abcdef123456\n', { 'dist/app.js': 'const k="abcdef123456";\n' });
  const cwd = process.cwd();
  process.chdir(leaky);
  try {
    assert.strictEqual(main(['--json']), 1);
  } finally {
    process.chdir(cwd);
  }
  process.chdir(clean);
  try {
    assert.strictEqual(main(['--json']), 0);
  } finally {
    process.chdir(cwd);
  }
});

test('missing build folder says so instead of crashing', () => {
  const dir = fixture('KEY=abcdef123456\n', { 'src/app.js': 'x\n' });
  const result = scan({ cwd: dir, minLength: 8 });
  assert.strictEqual(result.roots, 0);
  assert.strictEqual(result.hits.length, 0);
});

test('unknown option exits 2', () => {
  assert.strictEqual(main(['--nope']), 2);
});
