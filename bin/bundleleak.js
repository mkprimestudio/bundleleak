#!/usr/bin/env node
'use strict';

const fs = require('fs');
const path = require('path');

const DEFAULT_DIST = ['dist', 'build', 'out', 'public', 'www', 'static', '.next/static'];
const DEFAULT_ENV = ['.env', '.env.local', '.env.development', '.env.development.local',
  '.env.production', '.env.production.local'];
const SKIP_DIRS = new Set(['node_modules', '.git', '.svn', '.hg', '.cache', 'coverage']);
const PLACEHOLDER = /^(changeme|change[-_]?me|xxx+|todo|tbd|placeholder|example|sample|dummy|test[-_]?value|secret|password|passw0rd|1234|abc123|foo|bar)$/i;
const PLACEHOLDER_PREFIX = /^(your|replace|change|insert|paste)[-_]/i;

function usage() {
  return `bundleleak - check whether your build output contains real values from your .env files.

Usage:
  bundleleak [options]

Options:
  --dir, --dist <paths>   Build output folders to scan (comma separated). Default: ${DEFAULT_DIST.join(', ')}
  --env <paths>           Env files to read (comma separated). Default: ${DEFAULT_ENV.join(', ')}
  --min-length <n>        Shortest env value worth searching for. Default: 8
  --max-file-mb <n>       Skip files larger than this. Default: 8
  --json                  Machine readable output
  --quiet                 Only the summary line
  --help                  This text
  --version               Version

Exit code is 1 when a value from your env files is found in the build output, so it
works as a CI gate. Values are never printed in full: you get the variable name, the
file and line, and a masked value.`;
}

function parseArgs(argv) {
  const opts = { dist: null, env: null, minLength: 8, maxFileMb: 8, json: false, quiet: false };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    const next = () => {
      const v = argv[++i];
      if (v === undefined) throw new Error('Missing value after ' + arg);
      return v;
    };
    if (arg === '--help' || arg === '-h') { opts.help = true; }
    else if (arg === '--version' || arg === '-v') { opts.version = true; }
    else if (arg === '--json') { opts.json = true; }
    else if (arg === '--quiet' || arg === '-q') { opts.quiet = true; }
    else if (arg === '--dir' || arg === '--dist') { opts.dist = splitList(next()); }
    else if (arg === '--env') { opts.env = splitList(next()); }
    else if (arg === '--min-length') { opts.minLength = toNumber(next(), arg); }
    else if (arg === '--max-file-mb') { opts.maxFileMb = toNumber(next(), arg); }
    else throw new Error('Unknown option: ' + arg);
  }
  return opts;
}

function splitList(value) {
  return value.split(',').map((s) => s.trim()).filter(Boolean);
}

function toNumber(value, flag) {
  const n = Number(value);
  if (!Number.isFinite(n) || n < 0) throw new Error('Expected a number for ' + flag + ', got: ' + value);
  return n;
}

function parseEnvFile(text) {
  const entries = [];
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const eq = line.indexOf('=');
    if (eq <= 0) continue;
    const key = line.slice(0, eq).replace(/^export\s+/, '').trim();
    let value = line.slice(eq + 1).trim();
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
      value = value.slice(1, -1);
    }
    if (!key || !value) continue;
    entries.push({ key, value });
  }
  return entries;
}

function isPlaceholder(value) {
  if (PLACEHOLDER.test(value)) return true;
  if (PLACEHOLDER_PREFIX.test(value)) return true;
  if (/^[<{[]/.test(value)) return true;
  if (/^x+$/i.test(value)) return true;
  if (new Set(value).size <= 2) return true;
  if (/^(true|false|null|undefined)$/i.test(value)) return true;
  return false;
}

function isBinary(buffer) {
  const limit = Math.min(buffer.length, 1024);
  for (let i = 0; i < limit; i++) if (buffer[i] === 0) return true;
  return false;
}

function walk(root, maxBytes, found = []) {
  let entries;
  try { entries = fs.readdirSync(root, { withFileTypes: true }); } catch { return found; }
  for (const entry of entries) {
    const full = path.join(root, entry.name);
    if (entry.isDirectory()) {
      if (SKIP_DIRS.has(entry.name)) continue;
      walk(full, maxBytes, found);
    } else if (entry.isFile()) {
      let stat;
      try { stat = fs.statSync(full); } catch { continue; }
      if (stat.size > maxBytes) continue;
      found.push(full);
    }
  }
  return found;
}

function lineAt(text, offset) {
  let line = 1;
  for (let i = 0; i < offset && i < text.length; i++) if (text[i] === '\n') line++;
  return line;
}

function mask(value) {
  if (value.length <= 6) return value[0] + '…';
  return value.slice(0, 4) + '…' + value.slice(-2);
}

function scan(options) {
  const cwd = options.cwd || process.cwd();
  const envFiles = options.env || DEFAULT_ENV;
  const distDirs = options.dist || DEFAULT_DIST;
  const minLength = options.minLength == null ? 8 : options.minLength;
  const maxBytes = (options.maxFileMb == null ? 8 : options.maxFileMb) * 1024 * 1024;

  const secrets = [];
  for (const rel of envFiles) {
    const full = path.resolve(cwd, rel);
    if (!fs.existsSync(full)) continue;
    for (const entry of parseEnvFile(fs.readFileSync(full, 'utf8'))) {
      if (entry.value.length < minLength) continue;
      if (isPlaceholder(entry.value)) continue;
      secrets.push({ ...entry, source: rel });
    }
  }

  const roots = [];
  for (const rel of distDirs) {
    const full = path.resolve(cwd, rel);
    if (fs.existsSync(full)) roots.push(full);
  }

  const files = [];
  for (const root of roots) {
    const stat = fs.statSync(root);
    if (stat.isFile()) files.push(root);
    else walk(root, maxBytes, files);
  }

  const hits = [];
  for (const file of files) {
    let buffer;
    try { buffer = fs.readFileSync(file); } catch { continue; }
    if (isBinary(buffer)) continue;
    const text = buffer.toString('utf8');
    for (const secret of secrets) {
      const at = text.indexOf(secret.value);
      if (at === -1) continue;
      hits.push({
        key: secret.key,
        source: secret.source,
        file: path.relative(cwd, file) || path.basename(file),
        line: lineAt(text, at),
        masked: mask(secret.value)
      });
    }
  }

  const envInDist = [];
  for (const file of files) {
    const base = path.basename(file);
    if (base === '.env' || base.startsWith('.env.')) envInDist.push(path.relative(cwd, file));
  }

  return { secrets: secrets.length, roots: roots.length, files: files.length, hits, envInDist };
}

function formatText(result, options) {
  const lines = [];
  if (!options.quiet) {
    if (result.hits.length === 0 && result.envInDist.length === 0) {
      lines.push('No env values found in the build output.');
    }
    for (const hit of result.hits) {
      lines.push(`${hit.file}:${hit.line}  ${hit.key} (${hit.masked})  from ${hit.source}`);
    }
    for (const file of result.envInDist) {
      lines.push(`${file}  an env file itself is inside the build output`);
    }
    if (result.roots === 0) {
      lines.push('No build output folder found. Pass --dir dist (or your output folder).');
    }
  }
  const problems = result.hits.length + result.envInDist.length;
  lines.push(problems === 0
    ? `OK: ${result.secrets} env values checked against ${result.files} files in ${result.roots} output folders.`
    : `LEAK: ${result.hits.length} env value(s) and ${result.envInDist.length} env file(s) found in the build output.`);
  return lines.join('\n');
}

function main(argv) {
  let options;
  try {
    options = parseArgs(argv);
  } catch (error) {
    process.stderr.write('bundleleak: ' + error.message + '\n\n' + usage() + '\n');
    return 2;
  }
  if (options.help) { process.stdout.write(usage() + '\n'); return 0; }
  if (options.version) {
    process.stdout.write(require('../package.json').version + '\n');
    return 0;
  }
  const result = scan(options);
  if (options.json) process.stdout.write(JSON.stringify(result, null, 2) + '\n');
  else process.stdout.write(formatText(result, options) + '\n');
  return result.hits.length + result.envInDist.length > 0 ? 1 : 0;
}

if (require.main === module) {
  process.exitCode = main(process.argv.slice(2));
}

module.exports = { parseArgs, parseEnvFile, isPlaceholder, mask, scan, formatText, main };
