'use strict';

// Shared helpers for the `devpipe` CLI: argument parsing, shell/git runners,
// compact output, and failure-line extraction. Zero dependencies.

const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

const PLUGIN_ROOT = path.resolve(__dirname, '..', '..');
const SOURCE_FILE_RE = /\.(m|c)?[jt]sx?$|\.vue$|\.svelte$/;

const MS_PER_MINUTE = 60000;
const SH_TIMEOUT_MS = 10 * MS_PER_MINUTE;
const SH_MAX_BUFFER_BYTES = 64 * 1024 * 1024;
const EXIT_COMMAND_NOT_RUN = 127;
const EXIT_KILLED = 1;
const EXIT_FAILURE = 1;

const MAX_FAILURE_LINES = 20;
const MAX_FAILURE_LINE_CHARS = 240;
const ELLIPSIS = '...';
const ANSI_RE = /\x1b\[[0-9;]*[A-Za-z]/g;
const FAILURE_HINT_RE = new RegExp(
  '(error|fail|✗|×|✖|assert|expected|received|TS\\d{4}|cannot|not found|' +
    'exception)',
  'i',
);

// Bad CLI input: devpipe.js reports it as {ok:false,error} with exit 2.
class UsageError extends Error {
  constructor(message) {
    super(message);
    this.name = 'UsageError';
  }
}

const isNil = (value) => value === null || value === undefined;

// Read the flag at argv[index]: --k=v, --k v, or a bare --flag (true).
const readFlag = (argv, index) => {
  const arg = argv[index];
  const eqIndex = arg.indexOf('=');
  if (eqIndex !== -1) {
    const value = arg.slice(eqIndex + 1);
    return { key: arg.slice(2, eqIndex), value, used: 1 };
  }
  const next = argv[index + 1];
  const hasValue = !isNil(next) && !next.startsWith('--');
  if (hasValue) return { key: arg.slice(2), value: next, used: 2 };
  return { key: arg.slice(2), value: true, used: 1 };
};

// Parse argv into { _: positionals, flags }.
const parseArgs = (argv) => {
  const out = { _: [], flags: {} };
  let index = 0;
  while (index < argv.length) {
    const arg = argv[index];
    if (!arg.startsWith('--')) {
      out._.push(arg);
      index += 1;
      continue;
    }
    const flag = readFlag(argv, index);
    out.flags[flag.key] = flag.value;
    index += flag.used;
  }
  return out;
};

const exitCodeOf = (res) => {
  if (!isNil(res.status)) return res.status;
  return res.error ? EXIT_COMMAND_NOT_RUN : EXIT_KILLED;
};

// Run a command through the shell. Never throws: failures are in `code`.
const sh = (command, options = {}) => {
  const { cwd = process.cwd(), timeout = SH_TIMEOUT_MS, env = {} } = options;
  const res = spawnSync(command, {
    cwd,
    shell: true,
    encoding: 'utf8',
    timeout,
    maxBuffer: SH_MAX_BUFFER_BYTES,
    env: { ...process.env, CI: '1', FORCE_COLOR: '0', NO_COLOR: '1', ...env },
  });
  return {
    code: exitCodeOf(res),
    out: `${res.stdout || ''}${res.stderr || ''}`,
    timedOut: Boolean(res.error && res.error.code === 'ETIMEDOUT'),
  };
};

// Run git with an argument array (no shell). Trimmed stdout, or null on
// failure.
const git = (args, cwd = process.cwd()) => {
  const res = spawnSync('git', args, {
    cwd,
    encoding: 'utf8',
    maxBuffer: SH_MAX_BUFFER_BYTES,
  });
  return res.status === 0 ? res.stdout.trim() : null;
};

const gitLines = (args, cwd) => (git(args, cwd) || '').split('\n');

// Every file changed vs HEAD (tracked, staged or not) plus untracked files.
const changedFiles = (cwd = process.cwd()) => {
  const tracked = gitLines(['diff', '--name-only', 'HEAD'], cwd);
  const untrackedArgs = ['ls-files', '--others', '--exclude-standard'];
  const untracked = gitLines(untrackedArgs, cwd);
  return [...new Set([...tracked, ...untracked].filter(Boolean))];
};

const stripAnsi = (text) => String(text).replace(ANSI_RE, '');

const truncateLine = (line) => {
  if (line.length <= MAX_FAILURE_LINE_CHARS) return line;
  const keptChars = MAX_FAILURE_LINE_CHARS - ELLIPSIS.length;
  return `${line.slice(0, keptChars)}${ELLIPSIS}`;
};

// Pick the lines that explain a failure: error-looking lines first, else the
// tail.
const failureLines = (output, maxLines = MAX_FAILURE_LINES) => {
  const lines = stripAnsi(output)
    .split('\n')
    .map((line) => line.trimEnd())
    .filter(Boolean);
  const hits = lines.filter((line) => FAILURE_HINT_RE.test(line));
  const picked = hits.length ? hits : lines.slice(-maxLines);
  return picked.slice(0, maxLines).map(truncateLine);
};

// Returns null when the file is missing, unreadable or not valid JSON.
const readJson = (file) => {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (error) {
    return null;
  }
};

// Returns null when the file is missing or unreadable.
const readText = (file) => {
  try {
    return fs.readFileSync(file, 'utf8');
  } catch (error) {
    return null;
  }
};

// Print compact JSON (one line) — cheap for an agent to read.
const emit = (payload) => {
  process.stdout.write(JSON.stringify(payload) + '\n');
};

const emitFailure = (payload) => {
  emit(payload);
  process.exitCode = EXIT_FAILURE;
};

// Coerce a CLI value: JSON when it parses (numbers, booleans, arrays,
// objects); the raw string is the documented fallback when it does not.
const coerce = (raw) => {
  if (raw === 'true') return true;
  if (raw === 'false') return false;
  try {
    return JSON.parse(raw);
  } catch (error) {
    return raw;
  }
};

// Follow keys from root; undefined as soon as a step is null/undefined.
const getPath = (root, keys) =>
  keys.reduce((node, key) => (isNil(node) ? undefined : node[key]), root);

const isoNow = () => new Date().toISOString().replace(/\.\d{3}Z$/, 'Z');

module.exports = {
  PLUGIN_ROOT,
  SOURCE_FILE_RE,
  SH_TIMEOUT_MS,
  MS_PER_MINUTE,
  UsageError,
  isNil,
  parseArgs,
  sh,
  git,
  changedFiles,
  stripAnsi,
  failureLines,
  readJson,
  readText,
  emit,
  emitFailure,
  coerce,
  getPath,
  isoNow,
};