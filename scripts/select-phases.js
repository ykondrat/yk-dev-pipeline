#!/usr/bin/env node
'use strict';

// Interactive phase-selection menu for the dev pipeline.
// Renders the preset menu, lets the user pick a preset or a custom set, and
// normalizes free-form input to canonical phase names.
//
// Usage:
//   node scripts/select-phases.js            # interactive
//   node scripts/select-phases.js --json     # print only the final JSON result
//   node scripts/select-phases.js --preset a --entry investigation --json
//
// --entry brainstorm|investigation|none picks the entry phase that presets A/B
// start with: brainstorm (new feature, default), investigation (bug / refactor
// / perf), or none (short path — the request is already concrete, start at
// planning).

const readline = require('node:readline');
const { stdin, stdout } = require('node:process');

const render = require('./lib/render');

const EXIT_USAGE = 2;

const c = render.makeColors(Boolean(!process.env.NO_COLOR && stdout.isTTY));

const PHASES = render.PHASE_ORDER.map((name) => {
  const meta = render.PHASE_META[name];

  return { name, emoji: meta.emoji, color: c[meta.color], label: meta.label };
});

const ORDER = render.PHASE_ORDER;
const PHASE_BY_NAME = new Map(PHASES.map((phase) => [phase.name, phase]));

const PRESETS = {
  a: {
    emoji: '🚀',
    title: 'Full pipeline',
    desc: 'all phases',
    recommended: true,
    phases: [
      'brainstorm',
      'planning',
      'implementation',
      'code-review',
      'testing',
      'documentation',
    ],
  },
  b: {
    emoji: '🏗️',
    title: 'Quick build',
    desc: 'brainstorm/investigation → planning → implementation',
    phases: ['brainstorm', 'planning', 'implementation'],
  },
  c: {
    emoji: '✨',
    title: 'Review & polish',
    desc: 'code review → testing → documentation',
    phases: ['code-review', 'testing', 'documentation'],
  },
  d: {
    emoji: '🎛️',
    title: 'Custom',
    desc: 'pick individual phases',
    phases: null,
  },
};

// Own-property lookup, so input like "constructor" isn't mistaken for a preset.
const findPreset = (input) => {
  const key = String(input).trim().toLowerCase();
  return Object.hasOwn(PRESETS, key) ? PRESETS[key] : null;
};

// Short forms and common spellings; numbers 1-7 are added in pipeline order.
const ALIAS_GROUPS = {
  brainstorm: ['brainstorm', 'bs', 'brain', '1a'],
  investigation: ['investigation', 'investigate', 'inv', 'debug', '1b'],
  planning: ['planning', 'plan', 'plans'],
  implementation: ['implementation', 'implement', 'impl', 'build', 'code'],
  'code-review': ['code-review', 'codereview', 'code review', 'review', 'cr'],
  testing: ['testing', 'test', 'tests'],
  documentation: ['documentation', 'docs', 'doc', 'document'],
};

const buildAliases = () => {
  const aliases = new Map();

  for (const name of Object.keys(ALIAS_GROUPS)) {
    for (const alias of ALIAS_GROUPS[name]) aliases.set(alias, name);
  }
  for (let index = 0; index < ORDER.length; index++) {
    aliases.set(String(index + 1), ORDER[index]);
  }

  return aliases;
};

const ALIASES = buildAliases();

// brainstorm and investigation are mutually exclusive entry phases.
const ENTRY_PHASES = ['brainstorm', 'investigation'];
const ENTRY_VALUES = [...ENTRY_PHASES, 'none'];

const QUESTION =
  '  Which phases do you want to include in this pipeline run?\n';
const CUSTOM_HINT =
  '  Enter phases by number or name, comma-separated ' +
  '(e.g. "1,3,4" or "brainstorm, planning, impl").\n';
const CANCELLED = '\n  (no input — cancelled)\n';

// Line-queue reader over readline.createInterface, robust for interactive AND
// piped input. A bare sequence of question() calls drops buffered lines on
// piped stdin (the line arrives before the next listener is attached), so we
// buffer every line and hand them out on demand. ask() resolves null on EOF.
const createLineQueue = () => {
  const lines = [];
  let waiting = null;
  let isClosed = false;

  const settle = (value) => {
    const resolve = waiting;
    waiting = null;
    resolve(value);
  };
  const push = (line) => {
    if (waiting) settle(line);
    else lines.push(line);
  };
  const close = () => {
    isClosed = true;
    if (waiting) settle(null);
  };
  const next = () =>
    new Promise((resolve) => {
      if (lines.length) resolve(lines.shift());
      else if (isClosed) resolve(null);
      else waiting = resolve;
    });

  return { push, close, next };
};

const createReader = () => {
  const rl = readline.createInterface({ input: stdin, output: stdout });
  const queue = createLineQueue();

  rl.on('line', queue.push);
  rl.on('close', queue.close);

  const ask = (prompt) => {
    stdout.write(prompt);
    return queue.next();
  };

  return { ask, close: () => rl.close() };
};

// Map one free-form token to a canonical phase name, or null if unknown.
const normalizeToken = (token) => {
  const key = token.trim().toLowerCase().replace(/_/g, '-');

  return ALIASES.get(key) || null;
};

const hasBothEntries = (phases) =>
  ENTRY_PHASES.every((p) => phases.includes(p));

// Swap the preset's entry phase for the requested one (or drop it for "none").
const applyEntry = (phases, entry) => {
  if (!entry || entry === 'brainstorm') return phases;
  const hasEntryPhase = phases.some((p) => ENTRY_PHASES.includes(p));
  if (!hasEntryPhase) return phases;
  const rest = phases.filter((p) => !ENTRY_PHASES.includes(p));
  if (entry === 'none') return rest;

  return ORDER.filter((name) => name === entry || rest.includes(name));
};

// Normalize a comma/space separated string into { phases, unknown }, with
// phases in canonical pipeline order.
const normalizePhases = (input) => {
  const tokens = input.split(/[,\s]+/).filter(Boolean);
  const phases = new Set();
  const unknown = [];

  for (const token of tokens) {
    const canonical = normalizeToken(token);
    if (canonical) phases.add(canonical);
    else unknown.push(token);
  }

  return { phases: ORDER.filter((name) => phases.has(name)), unknown };
};

const renderPhase = (phase, index) => {
  const num = c.gray(`[${index}]`);
  const label = phase.color(phase.label);

  return `  ${num} ${phase.emoji} ${label} ${c.dim(`(${phase.name})`)}`;
};

const presetLine = (key, preset) => {
  const tag = c.bold(c.cyan(`[${key.toUpperCase()}]`));
  const title = c.bold(preset.title);
  const desc = c.dim(`(${preset.desc})`);
  const rec = preset.recommended ? c.green(' — recommended') : '';

  return `    ${tag} ${preset.emoji} ${title} ${desc}${rec}\n`;
};

const printHeader = () => {
  stdout.write('\n');
  stdout.write(c.bold(QUESTION));
  stdout.write('\n');
  stdout.write(c.bold('  Presets:\n'));
  for (const key of Object.keys(PRESETS)) {
    stdout.write(presetLine(key, PRESETS[key]));
  }
  stdout.write('\n');
};

const printSelection = (phases) => {
  stdout.write('\n');
  stdout.write(c.green(c.bold('  ✅ Selected phases:\n')));
  for (const name of phases) {
    const phase = PHASE_BY_NAME.get(name);
    stdout.write(`     ${phase.emoji} ${phase.color(phase.label)}\n`);
  }
  stdout.write('\n');
};

const printResult = (phases) => {
  stdout.write(JSON.stringify({ selected_phases: phases }) + '\n');
};

const printCustomMenu = () => {
  stdout.write(c.bold('\n  🎛️  Custom — pick individual phases:\n\n'));
  for (let index = 0; index < PHASES.length; index++) {
    stdout.write(renderPhase(PHASES[index], index + 1) + '\n');
  }
  stdout.write('\n' + c.dim(CUSTOM_HINT));
};

// Returns the message explaining why a custom selection is rejected, or null.
const customSelectionProblem = (phases, unknown) => {
  if (unknown.length) {
    return `  ✗ Unrecognized: ${unknown.join(', ')}. Try again.\n`;
  }
  if (!phases.length) return '  ✗ No phases selected. Enter at least one.\n';
  if (hasBothEntries(phases)) {
    return '  ✗ Pick brainstorm OR investigation, not both.\n';
  }

  return null;
};

const askCustom = async (ask) => {
  printCustomMenu();
  for (;;) {
    const answer = await ask(c.cyan('  › your selection: '));
    if (answer === null) return null;
    const { phases, unknown } = normalizePhases(answer);
    const problem = customSelectionProblem(phases, unknown);
    if (!problem) return phases;
    stdout.write(c.red(problem));
  }
};

const exitWithUsageError = (message) => {
  stdout.write(c.red(message));
  process.exit(EXIT_USAGE);
};

// Read a flag value supporting both "--flag value" and "--flag=value".
const argValue = (name) => {
  const argv = process.argv.slice(2);
  const inline = argv.find((arg) => arg.startsWith(name + '='));
  if (inline) return inline.slice(name.length + 1);
  const index = argv.indexOf(name);
  const next = index === -1 ? undefined : argv[index + 1];

  return next && !next.startsWith('-') ? next : null;
};

// Validated --entry value (null when absent). Exits 2 on an unknown value.
const readEntry = () => {
  const raw = argValue('--entry');
  if (raw === null) return null;
  const entry = raw.trim().toLowerCase();
  if (!ENTRY_VALUES.includes(entry)) {
    const allowed = ENTRY_VALUES.join(', ');
    exitWithUsageError(`✗ Unknown --entry "${raw}". Use ${allowed}.\n`);
  }

  return entry;
};

// Phases from --preset, or null when the Custom preset defers to --phases.
const presetPhases = (presetArg, phasesArg, entry) => {
  const preset = findPreset(presetArg);
  if (!preset) {
    const message = `✗ Unknown preset "${presetArg}". Use A, B, C, or D.\n`;
    exitWithUsageError(message);
  }
  if (preset.phases) return applyEntry(preset.phases, entry);
  if (!phasesArg) {
    exitWithUsageError('✗ Preset D (Custom) requires --phases "…".\n');
  }

  return null;
};

const flagPhases = (phasesArg) => {
  const { phases, unknown } = normalizePhases(phasesArg);
  if (unknown.length) {
    exitWithUsageError(`✗ Unrecognized phases: ${unknown.join(', ')}\n`);
  }
  if (!phases.length) exitWithUsageError('✗ No valid phases in --phases.\n');
  if (hasBothEntries(phases)) {
    exitWithUsageError(
      '✗ brainstorm and investigation are mutually exclusive — pick one.\n',
    );
  }

  return phases;
};

// Non-interactive selection: `--preset a|b|c|d` or `--phases "1,3,4"` / names.
// Prints the JSON result and returns the phases; null if no flag was given.
const resolveNonInteractive = () => {
  const presetArg = argValue('--preset');
  const phasesArg = argValue('--phases');
  if (!presetArg && !phasesArg) return null;
  const entry = readEntry();
  const fromPreset = presetArg
    ? presetPhases(presetArg, phasesArg, entry)
    : null;
  const phases = fromPreset === null ? flagPhases(phasesArg) : fromPreset;

  printResult(phases);
  return phases;
};

const askPreset = async (ask) => {
  for (;;) {
    const answer = await ask(c.cyan('  › choose a preset [A/B/C/D]: '));
    if (answer === null) return null;
    const preset = findPreset(answer);
    if (preset) return preset;
    stdout.write(c.red('  ✗ Please enter A, B, C, or D.\n'));
  }
};

const choosePhases = async (ask) => {
  const preset = await askPreset(ask);
  if (!preset) return null;
  if (preset.phases) return applyEntry(preset.phases, readEntry());

  return askCustom(ask);
};

const runInteractive = async (ask) => {
  printHeader();
  const phases = await choosePhases(ask);
  if (phases === null) {
    stdout.write(c.yellow(CANCELLED));
    return null;
  }
  if (!process.argv.includes('--json')) printSelection(phases);
  // Machine-readable result on the last line for callers that capture stdout.
  printResult(phases);

  return phases;
};

const main = async () => {
  // Non-interactive path (model-runnable): --preset / --phases → JSON only.
  if (resolveNonInteractive() !== null) return null;
  const { ask, close } = createReader();

  try {
    return await runInteractive(ask);
  } finally {
    close();
  }
};

main().catch((error) => {
  process.stderr.write(`select-phases failed: ${error.message}\n`);
  process.exit(1);
});