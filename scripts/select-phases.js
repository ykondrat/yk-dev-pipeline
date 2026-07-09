#!/usr/bin/env node
'use strict';

// Interactive phase-selection menu for the dev pipeline.
// Renders the preset menu, lets the user pick a preset or a custom set, and
// normalizes free-form input to canonical phase names.
//
// Usage:
//   node scripts/select-phases.js            # interactive
//   node scripts/select-phases.js --json     # print only the JSON result at the end

const readline = require('node:readline');
const { stdin, stdout } = require('node:process');

// Line-queue reader over readline.createInterface — robust for interactive AND
// piped input. A bare sequence of question() calls drops buffered lines on piped
// stdin (the line arrives before the next listener is attached), so we buffer every
// line and hand them out on demand. ask() resolves to null on EOF.
const createReader = () => {
  const rl = readline.createInterface({ input: stdin, output: stdout });
  const queue = [];
  let waiting = null;
  let closed = false;

  rl.on('line', (line) => {
    if (waiting) {
      const resolve = waiting;

      waiting = null;
      resolve(line);
    } else {
      queue.push(line);
    }
  });
  rl.on('close', () => {
    closed = true;
    if (waiting) {
      const resolve = waiting;

      waiting = null;
      resolve(null);
    }
  });

  const ask = (prompt) =>
    new Promise((resolve) => {
      stdout.write(prompt);
      if (queue.length) return resolve(queue.shift());
      if (closed) return resolve(null);
      waiting = resolve;
    });

  return { ask, close: () => rl.close() };
};

// ANSI colors — disabled when NO_COLOR is set or output is not a TTY.
const useColor = !process.env.NO_COLOR && stdout.isTTY;
const paint = (open, close) => (text) =>
  useColor ? `\x1b[${open}m${text}\x1b[${close}m` : text;

// orange/purple have no 8-color SGR code — use 256-color when the terminal
// supports it, otherwise fall back to the nearest 8-color approximation.
const has256 =
  Boolean(process.env.COLORTERM) || /-256(color)?/i.test(process.env.TERM || '');

const c = {
  bold: paint(1, 22),
  dim: paint(2, 22),
  red: paint(31, 39),
  green: paint(32, 39),
  yellow: paint(33, 39),
  blue: paint(34, 39),
  magenta: paint(35, 39),
  cyan: paint(36, 39),
  gray: paint(90, 39),
  orange: has256 ? paint('38;5;208', 39) : paint(33, 39),
  purple: has256 ? paint('38;5;135', 39) : paint(35, 39),
};

// Canonical phases in pipeline order, with display metadata.
const PHASES = [
  { name: 'brainstorm', emoji: '🧠', color: c.blue, label: 'Brainstorm' },
  { name: 'investigation', emoji: '🔎', color: c.purple, label: 'Investigation' },
  { name: 'planning', emoji: '📋', color: c.green, label: 'Planning' },
  { name: 'implementation', emoji: '⚡', color: c.orange, label: 'Implementation' },
  { name: 'code-review', emoji: '🔍', color: c.red, label: 'Code Review' },
  { name: 'testing', emoji: '🧪', color: c.yellow, label: 'Testing' },
  { name: 'documentation', emoji: '📝', color: c.cyan, label: 'Documentation' },
];

const ORDER = PHASES.map((p) => p.name);
const byName = new Map(PHASES.map((p) => [p.name, p]));

// Presets — each resolves to a set of canonical phase names.
const PRESETS = {
  a: {
    emoji: '🚀',
    title: 'Full pipeline',
    desc: 'all phases',
    recommended: true,
    phases: ['brainstorm', 'planning', 'implementation', 'code-review', 'testing', 'documentation'],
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
    phases: null, // resolved interactively
  },
};

// Aliases → canonical name. Includes short forms, numbers, and common spellings.
const ALIASES = new Map([
  ['brainstorm', 'brainstorm'], ['bs', 'brainstorm'], ['brain', 'brainstorm'], ['1a', 'brainstorm'],
  ['investigation', 'investigation'], ['investigate', 'investigation'], ['inv', 'investigation'], ['debug', 'investigation'], ['1b', 'investigation'],
  ['planning', 'planning'], ['plan', 'planning'], ['plans', 'planning'],
  ['implementation', 'implementation'], ['implement', 'implementation'], ['impl', 'implementation'], ['build', 'implementation'], ['code', 'implementation'],
  ['code-review', 'code-review'], ['codereview', 'code-review'], ['code review', 'code-review'], ['review', 'code-review'], ['cr', 'code-review'],
  ['testing', 'testing'], ['test', 'testing'], ['tests', 'testing'],
  ['documentation', 'documentation'], ['docs', 'documentation'], ['doc', 'documentation'], ['document', 'documentation'],
]);

// Numeric shortcuts for the custom picker (1-7 in pipeline order).
PHASES.forEach((p, i) => ALIASES.set(String(i + 1), p.name));

// Map one free-form token to a canonical phase name, or null if unknown.
const normalizeToken = (token) => {
  const key = token.trim().toLowerCase().replace(/_/g, '-');

  return ALIASES.get(key) || null;
};

// Normalize a free-form string (comma/space separated) into { phases, unknown }.
const normalizePhases = (input) => {
  const tokens = input.split(/[,\s]+/).filter(Boolean);
  const phases = new Set();
  const unknown = [];

  for (const token of tokens) {
    const canonical = normalizeToken(token);

    if (canonical) phases.add(canonical);
    else unknown.push(token);
  }
  // Return in canonical pipeline order.
  return { phases: ORDER.filter((n) => phases.has(n)), unknown };
};

const renderPhase = (p, index) => {
  const num = c.gray(`[${index}]`);

  return `  ${num} ${p.emoji} ${p.color(p.label)} ${c.dim(`(${p.name})`)}`;
};

const printHeader = () => {
  stdout.write('\n');
  stdout.write(c.bold('  Which phases do you want to include in this pipeline run?\n'));
  stdout.write('\n');
  stdout.write(c.bold('  Presets:\n'));

  for (const [key, preset] of Object.entries(PRESETS)) {
    const tag = c.bold(c.cyan(`[${key.toUpperCase()}]`));
    const title = c.bold(preset.title);
    const rec = preset.recommended ? c.green(' — recommended') : '';

    stdout.write(`    ${tag} ${preset.emoji} ${title} ${c.dim(`(${preset.desc})`)}${rec}\n`);
  }
  stdout.write('\n');
};

const printSelection = (phases) => {
  stdout.write('\n');
  stdout.write(c.green(c.bold('  ✅ Selected phases:\n')));

  for (const name of phases) {
    const p = byName.get(name);

    stdout.write(`     ${p.emoji} ${p.color(p.label)}\n`);
  }
  stdout.write('\n');
};

const askCustom = async (ask) => {
  stdout.write(c.bold('\n  🎛️  Custom — pick individual phases:\n\n'));
  PHASES.forEach((p, i) => stdout.write(renderPhase(p, i + 1) + '\n'));
  stdout.write(
    '\n' +
      c.dim('  Enter phases by number or name, comma-separated (e.g. "1,3,4" or "brainstorm, planning, impl").\n'),
  );

  for (;;) {
    const answer = await ask(c.cyan('  › your selection: '));
    if (answer === null) return null; // EOF
    const { phases, unknown } = normalizePhases(answer);
    if (unknown.length) {
      stdout.write(c.red(`  ✗ Unrecognized: ${unknown.join(', ')}. Try again.\n`));
      continue;
    }
    if (!phases.length) {
      stdout.write(c.red('  ✗ No phases selected. Enter at least one.\n'));
      continue;
    }
    return phases;
  }
};

// Read a flag value supporting both "--flag value" and "--flag=value".
const argValue = (name) => {
  const argv = process.argv.slice(2);
  const eq = argv.find((a) => a.startsWith(name + '='));
  if (eq) return eq.slice(name.length + 1);
  const i = argv.indexOf(name);
  return i !== -1 && argv[i + 1] && !argv[i + 1].startsWith('-') ? argv[i + 1] : null;
};

// Non-interactive selection: `--preset a|b|c|d` or `--phases "1,3,4"` / names.
// Prints the JSON result and returns the phases; returns undefined if no flag given.
const resolveNonInteractive = () => {
  const presetArg = argValue('--preset');
  const phasesArg = argValue('--phases');
  if (!presetArg && !phasesArg) return undefined;

  let phases;
  if (presetArg) {
    const preset = PRESETS[presetArg.trim().toLowerCase()];
    if (!preset) {
      stdout.write(c.red(`✗ Unknown preset "${presetArg}". Use A, B, C, or D.\n`));
      process.exit(2);
    }
    if (!preset.phases) {
      // Custom preset needs an explicit phase list.
      if (!phasesArg) {
        stdout.write(c.red('✗ Preset D (Custom) requires --phases "…".\n'));
        process.exit(2);
      }
      phases = null; // fall through to phasesArg
    } else {
      phases = preset.phases;
    }
  }
  if (phases == null && phasesArg) {
    const res = normalizePhases(phasesArg);
    if (res.unknown.length) {
      stdout.write(c.red(`✗ Unrecognized phases: ${res.unknown.join(', ')}\n`));
      process.exit(2);
    }
    if (!res.phases.length) {
      stdout.write(c.red('✗ No valid phases in --phases.\n'));
      process.exit(2);
    }
    phases = res.phases;
  }
  stdout.write(JSON.stringify({ selected_phases: phases }) + '\n');
  return phases;
};

const main = async () => {
  // Non-interactive path (model-runnable): --preset / --phases → JSON, no prompt.
  if (resolveNonInteractive() !== undefined) return;

  const jsonOnly = process.argv.includes('--json');
  const { ask, close } = createReader();

  try {
    printHeader();

    let phases;
    for (;;) {
      const answer = await ask(c.cyan('  › choose a preset [A/B/C/D]: '));
      if (answer === null) {
        stdout.write(c.yellow('\n  (no input — cancelled)\n'));
        return null;
      }
      const preset = PRESETS[answer.trim().toLowerCase()];
      if (!preset) {
        stdout.write(c.red('  ✗ Please enter A, B, C, or D.\n'));
        continue;
      }
      phases = preset.phases ? preset.phases : await askCustom(ask);
      if (phases === null) {
        stdout.write(c.yellow('\n  (no input — cancelled)\n'));
        return null;
      }
      break;
    }

    if (!jsonOnly) printSelection(phases);
    // Machine-readable result on the last line for callers that capture stdout.
    stdout.write(JSON.stringify({ selected_phases: phases }) + '\n');
    return phases;
  } finally {
    close();
  }
};

main().catch((error) => {
  process.stderr.write(`select-phases failed: ${error.message}\n`);
  process.exit(1);
});