'use strict';

// Shared rendering primitives for the pipeline work-summary CLI.
// Zero-dependency. Single source of truth for phase emoji/colors, status badges,
// bars, chips, boxes, and the pipeline progress footer.

// ---------------------------------------------------------------------------
// Phase metadata — the canonical emoji + color + label for every phase.
// (scripts/select-phases.js keeps its own copy; this is the summary CLI's source.)
// ---------------------------------------------------------------------------
const PHASE_ORDER = [
  'brainstorm',
  'investigation',
  'planning',
  'implementation',
  'code-review',
  'testing',
  'documentation',
];

const PHASE_META = {
  brainstorm: { emoji: '🧠', color: 'blue', label: 'Brainstorm' },
  investigation: { emoji: '🔎', color: 'purple', label: 'Investigation' },
  planning: { emoji: '📋', color: 'green', label: 'Planning' },
  implementation: { emoji: '⚡', color: 'orange', label: 'Implementation' },
  'code-review': { emoji: '🔍', color: 'red', label: 'Code Review' },
  testing: { emoji: '🧪', color: 'yellow', label: 'Testing' },
  documentation: { emoji: '📝', color: 'cyan', label: 'Documentation' },
};

const STATUS = {
  completed: { glyph: '✅', label: 'completed', color: 'green' },
  blocked: { glyph: '🛑', label: 'blocked', color: 'red' },
  'in-progress': { glyph: '⏳', label: 'in-progress', color: 'yellow' },
  pending: { glyph: '◻', label: 'pending', color: 'gray' },
};

// ---------------------------------------------------------------------------
// Color handling — honors --color, FORCE_COLOR / CLICOLOR_FORCE, NO_COLOR, TTY.
// ---------------------------------------------------------------------------
const resolveColor = ({ argv = [], env = {}, isTTY = false } = {}) => {
  const flagArg = argv.find((a) => a.startsWith('--color'));
  const flag = flagArg ? (flagArg.split('=')[1] || 'always') : null;

  if (flag === 'never') return false;
  if (flag === 'always') return true;
  if (env.FORCE_COLOR || env.CLICOLOR_FORCE) return true;
  if (env.NO_COLOR) return false;

  return Boolean(isTTY);
};

const makeColors = (useColor, env = process.env) => {
  const paint = (open, close) => (text) =>
    useColor ? `\x1b[${open}m${text}\x1b[${close}m` : String(text);
  // orange/purple have no 8-color SGR code — use 256-color when the terminal
  // supports it, otherwise fall back to the nearest 8-color approximation.
  const has256 = Boolean(env.COLORTERM) || /-256(color)?/i.test(env.TERM || '');
  return {
    enabled: useColor,
    reset: (t) => String(t),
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
};

// ---------------------------------------------------------------------------
// Width-aware helpers (strip ANSI, approximate emoji as 2 cells).
// ---------------------------------------------------------------------------
const ANSI_RE = /\x1b\[[0-9;]*m/g;
const stripAnsi = (s) => String(s).replace(ANSI_RE, '');

const isZeroWidth = (cp) => cp === 0xfe0f || (cp >= 0x0300 && cp <= 0x036f);

const displayWidth = (s) => {
  let w = 0;

  for (const ch of stripAnsi(s)) {
    const cp = ch.codePointAt(0);

    if (isZeroWidth(cp)) continue;
    w += /\p{Extended_Pictographic}/u.test(ch) ? 2 : 1;
  }

  return w;
};

const truncate = (s, max) => {
  const str = String(s || '');
  return str.length > max ? str.slice(0, max - 1) + '…' : str;
};

// ---------------------------------------------------------------------------
// Building blocks.
// ---------------------------------------------------------------------------
const statusBadge = (status, c) => {
  const s = STATUS[status] || { glyph: '•', label: status || 'unknown', color: 'gray' };
  return `${s.glyph} ${c[s.color](s.label)}`;
};

const statusGlyph = (status) => (STATUS[status] || { glyph: '·' }).glyph;

const verdictBadge = (verdict, c) => {
  if (!verdict) return null;
  const col = /block/i.test(verdict)
    ? 'red'
    : /request/i.test(verdict)
      ? 'yellow'
      : 'green';
  return c[col](c.bold(verdict));
};

// Header = title line + a colored underline rule. No right border, so it never
// misaligns with emoji (whose cell width varies across terminals).
const header = (title, { c, colorName = 'cyan', ascii = false } = {}) => {
  const paint = (c && c[colorName]) || ((x) => x);
  const rule = paint((ascii ? '-' : '─').repeat(Math.max(14, displayWidth(title))));
  return [title, rule];
};

const bar = (pct, { c, width = 18, target = 80 } = {}) => {
  const p = Math.max(0, Math.min(100, Math.round(Number(pct) || 0)));
  const filled = Math.round((p / 100) * width);
  const colorName = p >= target ? 'green' : p >= target * 0.7 ? 'yellow' : 'red';
  return `${c[colorName]('█'.repeat(filled))}${c.gray('░'.repeat(width - filled))} ${c.bold(p + '%')}`;
};

const SEVERITY = [
  ['critical', '🔴', 'red'],
  ['major', '🟡', 'yellow'],
  ['minor', '🔵', 'blue'],
  ['nitpick', '⚪', 'gray'],
];

const severityChips = (counts, c) =>
  SEVERITY.map(([k, emoji, col]) => {
    const n = (counts && counts[k]) != null ? counts[k] : 0;
    return `${emoji} ${c[col](String(n))} ${c.dim(k)}`;
  }).join('  ');

const kv = (label, value, c, pad = 10) =>
  `  ${c.gray(String(label).padEnd(pad))} ${value}`;

const outputsLine = (outputs, c) => {
  if (!Array.isArray(outputs) || outputs.length === 0) return null;
  return kv('Outputs', outputs.map((f) => `${c.cyan('📄')} ${f}`).join('  '), c);
};

const duration = (start, end) => {
  if (!start || !end) return null;
  const ms = new Date(end).getTime() - new Date(start).getTime();
  if (!Number.isFinite(ms) || ms < 0) return null;
  const s = Math.round(ms / 1000);
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m}m ${s % 60}s`;
  const h = Math.floor(m / 60);
  return `${h}h ${m % 60}m`;
};

// Per-phase duration. Uses the phase's own started_at when present; otherwise
// infers it as the gap since the previous completed phase (or pipeline creation).
const phaseDuration = (state, phase) => {
  const ps = state && state.phases && state.phases[phase];
  if (!ps || !ps.completed_at) return null;
  if (ps.started_at) return duration(ps.started_at, ps.completed_at);
  let prev = state.created_at || null;
  for (const p of PHASE_ORDER) {
    if (p === phase) break;
    const o = state.phases && state.phases[p];
    if (o && o.completed_at) prev = o.completed_at;
  }
  return duration(prev, ps.completed_at);
};

const pipelineFooter = (state, c) => {
  const phases =
    state && Array.isArray(state.selected_phases) && state.selected_phases.length
      ? state.selected_phases
      : PHASE_ORDER.filter((p) => state && state.phases && state.phases[p]);
  if (!phases.length) return null;
  const parts = phases.map((name) => {
    const meta = PHASE_META[name];
    const st = state && state.phases && state.phases[name] && state.phases[name].status;
    return `${meta ? meta.emoji : '•'}${statusGlyph(st)}`;
  });
  return kv('Pipeline', parts.join(c.gray(' → ')), c);
};

module.exports = {
  PHASE_ORDER,
  PHASE_META,
  STATUS,
  resolveColor,
  makeColors,
  stripAnsi,
  displayWidth,
  truncate,
  statusBadge,
  statusGlyph,
  verdictBadge,
  header,
  bar,
  severityChips,
  kv,
  outputsLine,
  duration,
  phaseDuration,
  pipelineFooter,
};
