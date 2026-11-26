'use strict';

// devpipe preflight — every Preflight check in one call, with named codes, so
// the orchestrator never guesses (and never pretends a missing tool exists).
//   --skip-context7   don't run `claude mcp list` (slow; use when already
//                     checked)
//   → {ok, codes[], agents, state, source_files, graph, graphify, context7}
// Blocking code: NO_AGENTS. Informational: NO_STATE, STATE_INVALID,
// NO_GRAPHIFY, NO_CONTEXT7, GRAPH_UNRECORDED, NO_SOURCE.

const fs = require('node:fs');
const path = require('node:path');
const {
  PLUGIN_ROOT,
  SOURCE_FILE_RE,
  sh,
  git,
  readJson,
  emit,
} = require('../cli-util');
const { findStateFile } = require('../state');
const { check, PHASES } = require('./state');

const CHECK_TIMEOUT_MS = 30000;
const MAX_REPORTED_ERRORS = 10;
const GRAPH_REPORT_FILE = 'graphify-out/GRAPH_REPORT.md';
// Fallback walk when `git ls-files` fails (e.g. git refuses a sandboxed repo
// with "dubious ownership"); capped so a huge tree cannot stall preflight.
const MAX_WALK_ENTRIES = 5000;
const WALK_SKIP_DIRS = new Set([
  'node_modules',
  '.git',
  'dist',
  'build',
  'coverage',
  'graphify-out',
]);

const CODE_RULES = [
  { code: 'NO_AGENTS', applies: (r) => r.agents.found !== r.agents.expected },
  { code: 'NO_STATE', applies: (r) => !r.state.exists },
  { code: 'STATE_INVALID', applies: (r) => r.state.exists && !r.state.valid },
  { code: 'NO_SOURCE', applies: (r) => !r.source_files },
  {
    code: 'GRAPH_UNRECORDED',
    applies: (r) => r.graph.exists && !r.graph.recorded,
  },
  { code: 'NO_GRAPHIFY', applies: (r) => !r.graphify.installed },
  {
    code: 'NO_CONTEXT7',
    applies: (r) => r.context7.checked && !r.context7.configured,
  },
];

// Returns null when no line of the output is a JSON object.
const lastJsonLine = (output) => {
  const lines = output.trim().split('\n').reverse();
  const line = lines.find((candidate) => candidate.trim().startsWith('{'));
  if (!line) return null;
  try {
    return JSON.parse(line);
  } catch (error) {
    return null;
  }
};

const runCheckScript = (scriptName) => {
  const script = path.join(PLUGIN_ROOT, 'scripts', scriptName);
  const command = `node "${script}" --check --json`;
  return lastJsonLine(sh(command, { timeout: CHECK_TIMEOUT_MS }).out) || {};
};

const agentsReport = () => {
  const agentFile = (name) => path.join(PLUGIN_ROOT, 'agents', `${name}.md`);
  const found = PHASES.filter((name) => fs.existsSync(agentFile(name)));
  return { found: found.length, expected: PHASES.length };
};

const stateReport = (file, state) => {
  const errors = state ? check(state) : [];
  return {
    file,
    exists: Boolean(state),
    valid: Boolean(state) && !errors.length,
    errors: errors.slice(0, MAX_REPORTED_ERRORS),
  };
};

const readEntries = (dir) => {
  try {
    return fs.readdirSync(dir, { withFileTypes: true });
  } catch (error) {
    process.stderr.write(`preflight: skipped ${dir}: ${error.message}\n`);
    return [];
  }
};

// Symlinks are not followed, so a link cycle cannot loop the walk.
const walkFiles = (rootDir) => {
  const files = [];
  const pendingDirs = [rootDir];
  let entryCount = 0;
  while (pendingDirs.length && entryCount < MAX_WALK_ENTRIES) {
    const dir = pendingDirs.pop();
    for (const entry of readEntries(dir)) {
      entryCount += 1;
      if (entryCount > MAX_WALK_ENTRIES) break;
      const entryPath = path.join(dir, entry.name);
      const isWalkable = entry.isDirectory() && !WALK_SKIP_DIRS.has(entry.name);
      if (isWalkable) pendingDirs.push(entryPath);
      else if (entry.isFile()) files.push(entryPath);
    }
  }
  return files;
};

const countSourceFiles = () => {
  const tracked = (git(['ls-files']) || '').split('\n').filter(Boolean);
  const files = tracked.length ? tracked : walkFiles('.');
  return files.filter((file) => SOURCE_FILE_RE.test(file)).length;
};

const graphReport = (state) => ({
  exists: fs.existsSync(GRAPH_REPORT_FILE),
  recorded: Boolean(state && state.code_graph && state.code_graph.report),
});

const graphifyReport = () => {
  const result = runCheckScript('ensure-graphify.js');
  return {
    installed: Boolean(result.installed),
    version: result.version || null,
  };
};

const context7Report = (flags) => {
  if (flags['skip-context7']) return { checked: false, configured: false };
  const result = runCheckScript('ensure-context7.js');
  return { checked: true, configured: Boolean(result.configured) };
};

const run = (args) => {
  const stateFile = findStateFile(process.cwd());
  const state = stateFile ? readJson(stateFile) : null;
  const report = {
    agents: agentsReport(),
    state: stateReport(stateFile, state),
    source_files: countSourceFiles(),
    graph: graphReport(state),
    graphify: graphifyReport(),
    context7: context7Report(args.flags),
  };
  const codes = CODE_RULES.filter((rule) => rule.applies(report)).map(
    (rule) => rule.code,
  );
  const isBlocked = codes.includes('NO_AGENTS');
  emit({ ok: !isBlocked, codes, plugin_root: PLUGIN_ROOT, ...report });
  if (isBlocked) process.exitCode = 1;
};

module.exports = { run };