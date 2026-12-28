#!/usr/bin/env node
'use strict';

// Pretty, colored, emoji console summary of a pipeline phase's work.
// Reads pipeline-state.json and (optionally) parses the phase's artifact files.
//
// Usage:
//   node scripts/summary.js [phase]        # default: current_phase
//   node scripts/summary.js --all          # every phase present in state
//   node scripts/summary.js code-review
//   node scripts/summary.js testing --cwd ./my-project
//   node scripts/summary.js --no-artifacts --color=never
//   node scripts/summary.js --all --state examples/pipeline-state.example.json
//   node scripts/summary.js --hook
//     SubagentStop hook: stdin JSON → {"systemMessage"}
//
// Flags: --all  --cwd <dir>  --state <file>  --hook
//        --color=auto|always|never  --ascii  --no-artifacts  --help
//
// Exit codes: 0 ok · 1 no state file · 2 unknown phase. --hook always exits 0
// (a hook must never break the session) and prints nothing when there's
// nothing to show.
//
// Color renders in a real terminal (TTY). When piped/captured it auto-disables
// (clean emoji/plain text) unless --color=always / FORCE_COLOR is set.

const fs = require('node:fs');
const path = require('node:path');
const { stdout } = require('node:process');

const render = require('./lib/render');
const { findStateFile, loadState } = require('./lib/state');
const parsers = require('./lib/artifacts');
const { readEntries, isQuickRun } = require('./lib/transcript');

const RENDERERS = {
  brainstorm: require('./lib/phases/brainstorm'),
  investigation: require('./lib/phases/investigation'),
  planning: require('./lib/phases/planning'),
  implementation: require('./lib/phases/implementation'),
  'code-review': require('./lib/phases/code-review'),
  testing: require('./lib/phases/testing'),
  documentation: require('./lib/phases/documentation'),
};

const HELP = [
  'pipeline work-summary',
  '',
  'Usage: node scripts/summary.js [phase] [options]',
  '',
  'Arguments:',
  `  phase                 One of: ${render.PHASE_ORDER.join(', ')}`,
  "                        (default: the state's current_phase)",
  '',
  'Options:',
  '  --all                 Summarize every phase present in ' +
    'pipeline-state.json',
  '  --cwd <dir>           Directory to search for pipeline-state.json ' +
    '(default: cwd)',
  '  --state <file>        Use this state file directly (e.g. an example file)',
  '  --hook                Run as a Claude Code SubagentStop hook: ' +
    'read the hook JSON on',
  '                        stdin, print {"systemMessage": "<summary>"} ' +
    'for a finished',
  '                        pipeline phase so the user sees it, ' +
    'else print nothing',
  '  --color=auto|always|never   Color mode ' +
    '(default: auto — color only in a TTY)',
  '  --ascii               Use ASCII box characters instead of Unicode',
  '  --no-artifacts        Render from pipeline-state.json only ' +
    '(skip parsing .md files)',
  '  -h, --help            Show this help',
  '',
].join('\n');

// Claude Code rejects a systemMessage over 10,000 chars — stay under it.
const HOOK_MESSAGE_MAX_CHARS = 9500;
const FINISHED_STATUSES = ['completed', 'blocked'];

const DEFAULT_OPTIONS = {
  phase: null,
  all: false,
  cwd: null,
  state: null,
  hook: false,
  ascii: false,
  artifacts: true,
  help: false,
};

const BOOLEAN_FLAGS = new Map([
  ['--all', { key: 'all', value: true }],
  ['--ascii', { key: 'ascii', value: true }],
  ['--no-artifacts', { key: 'artifacts', value: false }],
  ['-h', { key: 'help', value: true }],
  ['--help', { key: 'help', value: true }],
  ['--hook', { key: 'hook', value: true }],
]);

const VALUE_FLAGS = new Map([
  ['--cwd', 'cwd'],
  ['--state', 'state'],
]);

const INLINE_FLAGS = [
  { prefix: '--cwd=', key: 'cwd' },
  { prefix: '--state=', key: 'state' },
];

// --color is read separately by render.resolveColor, so it is not a flag here.
const readFlag = (argv, index) => {
  const arg = argv[index];
  if (BOOLEAN_FLAGS.has(arg)) return { ...BOOLEAN_FLAGS.get(arg), skip: 0 };
  if (VALUE_FLAGS.has(arg)) {
    return { key: VALUE_FLAGS.get(arg), value: argv[index + 1], skip: 1 };
  }
  const inline = INLINE_FLAGS.find((flag) => arg.startsWith(flag.prefix));
  if (!inline) return null;

  return { key: inline.key, value: arg.slice(inline.prefix.length), skip: 0 };
};

const parseArgs = (argv) => {
  const opts = { ...DEFAULT_OPTIONS };

  for (let i = 0; i < argv.length; i++) {
    const flag = readFlag(argv, i);
    if (flag) {
      opts[flag.key] = flag.value;
      i += flag.skip;
    } else if (!argv[i].startsWith('-') && !opts.phase) {
      opts.phase = argv[i];
    }
  }

  return opts;
};

const findOutput = (ps, pattern) =>
  Array.isArray(ps.outputs) ? ps.outputs.find((f) => pattern.test(f)) : null;

const read = (dir, file) => parsers.readArtifact(dir, file);

const ARTIFACT_LOADERS = {
  brainstorm: (dir) => ({ spec: parsers.parseSpec(read(dir, 'spec.md')) }),
  investigation: (dir, ps) => {
    const file = findOutput(ps, /investigation.*\.md$/i) || '';

    return { investigation: parsers.parseInvestigation(read(dir, file)) };
  },
  planning: (dir) => ({ plan: parsers.parsePlan(read(dir, 'plan.md')) }),
  'code-review': (dir) => ({
    review: parsers.parseReview(read(dir, 'review.md')),
  }),
  testing: (dir) => ({
    testReport: parsers.parseTestReport(read(dir, 'test-report.md')),
  }),
  documentation: (dir) => ({
    docReport: parsers.parseDocReport(read(dir, 'doc-report.md')),
  }),
};

const loadArtifacts = (phase, ps, dir) => {
  const loader = ARTIFACT_LOADERS[phase];

  return loader ? loader(dir, ps) : {};
};

const renderBody = (phase, ps, { state, dir, c, opts }) => {
  if ((ps.status || 'pending') === 'pending') {
    const notRun = render.kv('', c.dim('not run yet'), c);

    return { headSuffix: null, lines: [notRun] };
  }
  const artifacts = opts.artifacts ? loadArtifacts(phase, ps, dir) : {};
  const result = RENDERERS[phase](ps, { c, artifacts, state });

  return { headSuffix: result.headSuffix || null, lines: result.lines || [] };
};

// Header line: emoji  LABEL  ·  status badge  ·  duration  ·  phase suffix
const renderTitle = (phase, ps, headSuffix, { state, c }) => {
  const meta = render.PHASE_META[phase];
  const label = c.bold(c[meta.color](meta.label.toUpperCase()));
  const phaseTime = render.phaseDuration(state, phase);
  const parts = [
    `${meta.emoji}  ${label}`,
    render.statusBadge(ps.status || 'pending', c),
    phaseTime ? c.dim(phaseTime) : null,
    headSuffix,
  ];

  return parts.filter(Boolean).join(`  ${c.gray('·')}  `);
};

const renderPhase = (phase, ctx) => {
  const { state, c, opts } = ctx;
  const ps = (state.phases && state.phases[phase]) || {};
  const body = renderBody(phase, ps, ctx);
  const title = renderTitle(phase, ps, body.headSuffix, ctx);
  const headerOptions = {
    c,
    colorName: render.PHASE_META[phase].color,
    ascii: opts.ascii,
  };

  return ['', ...render.header(title, headerOptions), ...body.lines];
};

const renderSummary = (phases, ctx) => {
  const lines = phases.flatMap((phase) => renderPhase(phase, ctx));
  const footer = render.pipelineFooter(ctx.state, ctx.c);

  if (footer) lines.push('', footer);
  lines.push('');

  return lines.join('\n') + '\n';
};

const stateLocation = (opts) => {
  if (opts.state) return ` at ${opts.state}`;
  if (opts.cwd) return ` under ${opts.cwd}`;

  return '';
};

const missingStateResult = (opts, c) => {
  const stateName = c.bold('pipeline-state.json');
  const flags = `${c.cyan('--cwd <dir>')} / ${c.cyan('--state <file>')}`;
  const text =
    `\n  ${c.yellow('◇')}  No ${stateName} found${stateLocation(opts)}.\n` +
    `     Run a pipeline phase first, or pass ${flags}.\n\n`;

  return { code: 1, text, state: null };
};

const unknownPhaseResult = (target, c) => {
  const text =
    `\n  ${c.red('✗')}  Unknown phase ${c.bold(String(target))}.\n` +
    `     Expected one of: ${render.PHASE_ORDER.join(', ')}\n\n`;

  return { code: 2, text, state: null };
};

const isKnownPhase = (phase) =>
  Boolean(phase) && Object.hasOwn(render.PHASE_META, phase);

const presentPhases = (state) => {
  const order = render.PHASE_ORDER;
  const present = order.filter((p) => state.phases && state.phases[p]);
  if (present.length) return present;
  const selected = state.selected_phases || [];

  return order.filter((p) => selected.includes(p));
};

const resolveStateFile = (opts) =>
  opts.state ? path.resolve(opts.state) : findStateFile(opts.cwd);

// Render the summary text. Returns { code, text, state }; never writes/exits.
const buildSummary = (opts, c) => {
  const stateFile = resolveStateFile(opts);
  const state = loadState(stateFile);
  if (!state) return missingStateResult(opts, c);
  const target = opts.phase || state.current_phase;
  if (!opts.all && !isKnownPhase(target)) return unknownPhaseResult(target, c);
  const phases = opts.all ? presentPhases(state) : [target];
  const ctx = { state, dir: path.dirname(stateFile), c, opts };

  return { code: 0, text: renderSummary(phases, ctx), state };
};

// Returns the parsed hook payload, or null when stdin is not valid JSON —
// a hook stays silent on bad input rather than breaking the session.
const readHookInput = () => {
  try {
    return JSON.parse(fs.readFileSync(0, 'utf8') || '{}');
  } catch (error) {
    return null;
  }
};

const hookPhase = (input) => {
  const agent = String(input.agent_type || '').split(':').pop();

  return Object.hasOwn(render.PHASE_META, agent) ? agent : null;
};

// A /quick run is not a phase, so an old phase summary must not follow it.
const isQuickHook = (input) =>
  Boolean(input.agent_transcript_path) &&
  isQuickRun(readEntries(input.agent_transcript_path));

const isPhaseFinished = (state, phase) => {
  const ps = state && state.phases && state.phases[phase];

  return Boolean(ps) && FINISHED_STATUSES.includes(ps.status);
};

const hookMessage = (text) => {
  const body = text.trim();
  if (body.length <= HOOK_MESSAGE_MAX_CHARS) return body;

  return `${body.slice(0, HOOK_MESSAGE_MAX_CHARS)}\n…(truncated)`;
};

// SubagentStop hook. Shows the summary only when a pipeline phase agent
// stopped with its phase finished (completed or blocked) — not on NEEDS_INPUT
// pauses, not for unrelated agents.
const runHook = () => {
  const input = readHookInput();
  if (!input) return;
  const phase = hookPhase(input);
  if (!phase || isQuickHook(input)) return;
  const opts = { ...DEFAULT_OPTIONS, phase, cwd: input.cwd || null };
  const summary = buildSummary(opts, render.makeColors(false));
  if (summary.code !== 0 || !isPhaseFinished(summary.state, phase)) return;
  const message = hookMessage(summary.text);

  stdout.write(JSON.stringify({ systemMessage: message }) + '\n');
};

const errorMessage = (error) =>
  error && error.message ? error.message : String(error);

// A hook must never break the session: report on stderr, keep exit code 0.
const runHookSafely = () => {
  try {
    runHook();
  } catch (error) {
    process.stderr.write(`summary --hook failed: ${errorMessage(error)}\n`);
  }
};

const runCli = (argv, opts) => {
  const isTTY = Boolean(stdout.isTTY);
  const useColor = render.resolveColor({ argv, env: process.env, isTTY });
  const { code, text } = buildSummary(opts, render.makeColors(useColor));

  stdout.write(text);
  if (code) process.exitCode = code;
};

const main = () => {
  const argv = process.argv.slice(2);
  const opts = parseArgs(argv);

  if (opts.help) stdout.write(HELP);
  else if (opts.hook) runHookSafely();
  else runCli(argv, opts);
};

try {
  main();
} catch (error) {
  process.stderr.write(`summary failed: ${errorMessage(error)}\n`);
  process.exit(1);
}
