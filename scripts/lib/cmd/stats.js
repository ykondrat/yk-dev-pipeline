'use strict';

// devpipe stats — how long the phase agents work, from Claude Code's own
// transcripts on this machine. Read-only; nothing leaves the machine.
//
//   --all            every project (default: the current directory's project)
//   --since <date>   only runs that started on or after this date
//   --json           JSON instead of a table
//
// Runs are grouped by phase, effort and model, so a change of effort shows up
// as a new row next to the old one. Quick runs (/quick) get their own rows.
//
// Time is the sum of the gaps between transcript entries: a gap that ends in
// an assistant message is model time, one that ends in a tool result is
// command time (permission prompts included). Waiting for the user and gaps
// over MAX_GAP_MS (a closed laptop, a paused session) are not counted.

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {
  MS_PER_MINUTE,
  UsageError,
  readJson,
  emit,
} = require('../cli-util');
const { PHASE_ORDER } = require('../render');
const { readEntries, blocksOf, isQuickRun } = require('../transcript');

const AGENT_PREFIX = 'dev-pipeline:';
const META_SUFFIX = '.meta.json';
const MAX_GAP_MS = 15 * MS_PER_MINUTE;
const MIN_TURNS = 3;
const MINUTES_PER_HOUR = 60;
const TOKENS_PER_K = 1000;
const SYNTHETIC_MODEL = '<synthetic>';
const UNKNOWN = 'unknown';
const USAGE = 'usage: devpipe stats [--all] [--since YYYY-MM-DD] [--json]';
const FLAGS = ['all', 'since', 'json'];

const COLUMNS = [
  { title: 'phase', value: (row) => row.phase },
  { title: 'effort', value: (row) => row.effort },
  { title: 'model', value: (row) => row.model },
  { title: 'runs', value: (row) => row.runs },
  { title: 'min/run', value: (row) => row.median_minutes },
  { title: 'model %', value: (row) => row.model_percent },
  { title: 'turns', value: (row) => row.median_turns },
  { title: 'out tok k', value: (row) => row.median_output_k },
  { title: 'total h', value: (row) => row.total_hours },
];
const TEXT_COLUMNS = 3;

const round1 = (value) => Math.round(value * 10) / 10;

const sum = (values) => values.reduce((total, value) => total + value, 0);

const median = (values) => {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  if (sorted.length % 2) return sorted[middle];
  return (sorted[middle - 1] + sorted[middle]) / 2;
};

const projectsDir = () => {
  const configDir =
    process.env.CLAUDE_CONFIG_DIR || path.join(os.homedir(), '.claude');
  return path.join(configDir, 'projects');
};

// Claude Code names a project's folder after its path: /a/b.c → -a-b-c.
const projectFolder = (cwd) => cwd.replace(/[^a-zA-Z0-9]/g, '-');

const listMetaFiles = (dir) => {
  if (!fs.existsSync(dir)) return [];
  return fs
    .readdirSync(dir, { recursive: true })
    .map(String)
    .filter((name) => name.endsWith(META_SUFFIX))
    .map((name) => path.join(dir, name));
};

const isToolResult = (entry) =>
  blocksOf(entry).some((block) => block.type === 'tool_result');

const measureTime = (entries) => {
  const time = { modelMs: 0, commandMs: 0 };
  entries.slice(1).forEach((entry, index) => {
    const gap = entry.at - entries[index].at;
    if (gap > MAX_GAP_MS) return;
    if (entry.type === 'assistant') time.modelMs += gap;
    else if (isToolResult(entry)) time.commandMs += gap;
  });
  return time;
};

// One turn is one message id: its blocks are logged as separate entries, each
// with the usage so far.
const outputTokensByTurn = (answers) => {
  const turns = new Map();
  answers.forEach(({ message }) => {
    const tokens = (message.usage && message.usage.output_tokens) || 0;
    turns.set(message.id, Math.max(turns.get(message.id) || 0, tokens));
  });
  return [...turns.values()];
};

// Returns null for other agents and for runs too short to say anything.
const readRun = (metaFile) => {
  const agent = String((readJson(metaFile) || {}).agentType || '');
  if (!agent.startsWith(AGENT_PREFIX)) return null;
  const file = `${metaFile.slice(0, -META_SUFFIX.length)}.jsonl`;
  const entries = readEntries(file);
  const answers = entries.filter(
    (entry) =>
      entry.type === 'assistant' && entry.message.model !== SYNTHETIC_MODEL,
  );
  const tokens = outputTokensByTurn(answers);
  if (tokens.length < MIN_TURNS) return null;
  const phase = agent.slice(AGENT_PREFIX.length);
  return {
    phase: isQuickRun(entries) ? `${phase} (quick)` : phase,
    effort: answers[0].effort || UNKNOWN,
    model: answers[0].message.model || UNKNOWN,
    startedAt: entries[0].at,
    turns: tokens.length,
    outputTokens: sum(tokens),
    ...measureTime(entries),
  };
};

const summarize = (runs) => {
  const modelMs = sum(runs.map((run) => run.modelMs));
  const activeMs = runs.map((run) => run.modelMs + run.commandMs);
  const totalMs = sum(activeMs);
  const outputTokens = median(runs.map((run) => run.outputTokens));
  const { phase, effort, model } = runs[0];
  return {
    phase,
    effort,
    model,
    runs: runs.length,
    median_minutes: round1(median(activeMs) / MS_PER_MINUTE),
    model_percent: totalMs ? Math.round((100 * modelMs) / totalMs) : 0,
    median_turns: Math.round(median(runs.map((run) => run.turns))),
    median_output_k: Math.round(outputTokens / TOKENS_PER_K),
    total_hours: round1(totalMs / MS_PER_MINUTE / MINUTES_PER_HOUR),
  };
};

const phaseRank = (row) => PHASE_ORDER.indexOf(row.phase.split(' ')[0]);

const groupRuns = (runs) => {
  const groups = new Map();
  runs.forEach((run) => {
    const key = [run.phase, run.effort, run.model].join('|');
    groups.set(key, [...(groups.get(key) || []), run]);
  });
  return [...groups.values()]
    .map(summarize)
    .sort(
      (a, b) =>
        phaseRank(a) - phaseRank(b) ||
        a.phase.localeCompare(b.phase) ||
        b.runs - a.runs,
    );
};

const table = (rows) => {
  const titles = COLUMNS.map((column) => column.title);
  const body = rows.map((row) =>
    COLUMNS.map((column) => String(column.value(row))),
  );
  const lines = [titles, ...body];
  const widths = titles.map((_, index) =>
    Math.max(...lines.map((cells) => cells[index].length)),
  );
  const pad = (cell, index) =>
    index < TEXT_COLUMNS
      ? cell.padEnd(widths[index])
      : cell.padStart(widths[index]);
  return lines.map((cells) => cells.map(pad).join('  ')).join('\n');
};

const parseSince = (value) => {
  if (value === undefined) return 0;
  const since = Date.parse(value);
  if (Number.isNaN(since)) throw new UsageError(USAGE);
  return since;
};

const run = ({ _: extra, flags }) => {
  const isUnknown = (flag) => !FLAGS.includes(flag);
  if (extra.length || Object.keys(flags).some(isUnknown)) {
    throw new UsageError(USAGE);
  }
  const since = parseSince(flags.since);
  const root = projectsDir();
  const dir = flags.all ? root : path.join(root, projectFolder(process.cwd()));
  const runs = listMetaFiles(dir)
    .map(readRun)
    .filter((item) => item && item.startedAt >= since);
  const rows = groupRuns(runs);
  if (flags.json) {
    emit({ ok: true, runs: runs.length, rows });
    return;
  }
  const hint = flags.all ? '' : ' for this project (try --all)';
  const text = rows.length ? table(rows) : `No pipeline agent runs${hint}.`;
  process.stdout.write(`${text}\n`);
};

module.exports = { run };
