'use strict';

// Shared rendering primitives for the pipeline work-summary CLI.
// Zero-dependency. Single source of truth for phase emoji/colors, status
// badges, bars, chips, boxes, and the pipeline progress footer.

// Canonical phase order and display metadata, shared by summary.js and
// select-phases.js.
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

const SEVERITY = [
  { key: 'critical', emoji: '🔴', color: 'red' },
  { key: 'major', emoji: '🟡', color: 'yellow' },
  { key: 'minor', emoji: '🔵', color: 'blue' },
  { key: 'nitpick', emoji: '⚪', color: 'gray' },
];

const ANSI_RE = /\x1b\[[0-9;]*m/g;
const VARIATION_SELECTOR_16 = 0xfe0f;
const COMBINING_MARKS_FIRST = 0x0300;
const COMBINING_MARKS_LAST = 0x036f;
const EMOJI_WIDTH_CELLS = 2;
const MIN_RULE_WIDTH_CELLS = 14;
const BAR_WIDTH_CELLS = 18;
const BAR_TARGET_PCT = 80;
const BAR_WARN_RATIO = 0.7;
const KV_LABEL_WIDTH = 10;
const MS_PER_SECOND = 1000;
const SECONDS_PER_MINUTE = 60;
const MINUTES_PER_HOUR = 60;

const isNil = (value) => value === undefined || value === null;

// Honors --color, FORCE_COLOR / CLICOLOR_FORCE, NO_COLOR, TTY.
const resolveColor = ({ argv = [], env = {}, isTTY = false } = {}) => {
  const flagArg = argv.find((a) => a.startsWith('--color'));
  const flag = flagArg ? flagArg.split('=')[1] || 'always' : null;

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
  const has256Colors =
    Boolean(env.COLORTERM) || /-256(color)?/i.test(env.TERM || '');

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
    orange: has256Colors ? paint('38;5;208', 39) : paint(33, 39),
    purple: has256Colors ? paint('38;5;135', 39) : paint(35, 39),
  };
};

// Width-aware helpers: strip ANSI and approximate emoji as 2 cells.
const stripAnsi = (s) => String(s).replace(ANSI_RE, '');

const isZeroWidth = (codePoint) =>
  codePoint === VARIATION_SELECTOR_16 ||
  (codePoint >= COMBINING_MARKS_FIRST && codePoint <= COMBINING_MARKS_LAST);

const charWidthCells = (char) =>
  /\p{Extended_Pictographic}/u.test(char) ? EMOJI_WIDTH_CELLS : 1;

const displayWidth = (s) => {
  let widthCells = 0;

  for (const char of stripAnsi(s)) {
    if (isZeroWidth(char.codePointAt(0))) continue;
    widthCells += charWidthCells(char);
  }

  return widthCells;
};

const truncate = (s, maxLength) => {
  const str = String(s || '');

  return str.length > maxLength ? str.slice(0, maxLength - 1) + '…' : str;
};

const statusBadge = (status, c) => {
  const fallback = { glyph: '•', label: status || 'unknown', color: 'gray' };
  const meta = STATUS[status] || fallback;

  return `${meta.glyph} ${c[meta.color](meta.label)}`;
};

const statusGlyph = (status) => (STATUS[status] || { glyph: '·' }).glyph;

const verdictColor = (verdict) => {
  if (/block/i.test(verdict)) return 'red';
  if (/request/i.test(verdict)) return 'yellow';

  return 'green';
};

const verdictBadge = (verdict, c) => {
  if (!verdict) return null;

  return c[verdictColor(verdict)](c.bold(verdict));
};

// Header = title line + a colored underline rule. No right border, so it never
// misaligns with emoji (whose cell width varies across terminals).
const header = (title, { c, colorName = 'cyan', ascii = false } = {}) => {
  const paint = (c && c[colorName]) || ((x) => x);
  const ruleChar = ascii ? '-' : '─';
  const ruleWidth = Math.max(MIN_RULE_WIDTH_CELLS, displayWidth(title));

  return [title, paint(ruleChar.repeat(ruleWidth))];
};

const barColor = (percent, target) => {
  if (percent >= target) return 'green';
  if (percent >= target * BAR_WARN_RATIO) return 'yellow';

  return 'red';
};

const clampPercent = (pct) =>
  Math.max(0, Math.min(100, Math.round(Number(pct) || 0)));

const bar = (pct, options = {}) => {
  const { c, width = BAR_WIDTH_CELLS, target = BAR_TARGET_PCT } = options;
  const percent = clampPercent(pct);
  const filled = Math.round((percent / 100) * width);
  const paint = c[barColor(percent, target)];
  const track = c.gray('░'.repeat(width - filled));

  return `${paint('█'.repeat(filled))}${track} ${c.bold(percent + '%')}`;
};

const severityCount = (counts, key) =>
  isNil(counts && counts[key]) ? 0 : counts[key];

const severityChips = (counts, c) =>
  SEVERITY.map((severity) => {
    const count = String(severityCount(counts, severity.key));
    const paintedCount = c[severity.color](count);

    return `${severity.emoji} ${paintedCount} ${c.dim(severity.key)}`;
  }).join('  ');

const kv = (label, value, c, labelWidth = KV_LABEL_WIDTH) =>
  `  ${c.gray(String(label).padEnd(labelWidth))} ${value}`;

const outputsLine = (outputs, c) => {
  if (!Array.isArray(outputs) || outputs.length === 0) return null;
  const files = outputs.map((file) => `${c.cyan('📄')} ${file}`);

  return kv('Outputs', files.join('  '), c);
};

const formatSeconds = (totalSeconds) => {
  if (totalSeconds < SECONDS_PER_MINUTE) return `${totalSeconds}s`;
  const minutes = Math.floor(totalSeconds / SECONDS_PER_MINUTE);
  if (minutes < MINUTES_PER_HOUR) {
    return `${minutes}m ${totalSeconds % SECONDS_PER_MINUTE}s`;
  }
  const hours = Math.floor(minutes / MINUTES_PER_HOUR);

  return `${hours}h ${minutes % MINUTES_PER_HOUR}m`;
};

const duration = (start, end) => {
  if (!start || !end) return null;
  const elapsedMs = new Date(end).getTime() - new Date(start).getTime();
  if (!Number.isFinite(elapsedMs) || elapsedMs < 0) return null;

  return formatSeconds(Math.round(elapsedMs / MS_PER_SECOND));
};

const previousCompletion = (state, phase) => {
  let previous = state.created_at || null;

  for (const name of PHASE_ORDER) {
    if (name === phase) break;
    const other = state.phases && state.phases[name];
    if (other && other.completed_at) previous = other.completed_at;
  }

  return previous;
};

// Uses the phase's own started_at when present; otherwise infers it as the
// gap since the previous completed phase (or pipeline creation).
const phaseDuration = (state, phase) => {
  const ps = state && state.phases && state.phases[phase];
  if (!ps || !ps.completed_at) return null;
  if (ps.started_at) return duration(ps.started_at, ps.completed_at);

  return duration(previousCompletion(state, phase), ps.completed_at);
};

const phaseStatus = (state, name) =>
  state && state.phases && state.phases[name] && state.phases[name].status;

const footerPhases = (state) => {
  const selected = state && state.selected_phases;
  if (Array.isArray(selected) && selected.length) return selected;

  return PHASE_ORDER.filter((p) => state && state.phases && state.phases[p]);
};

const pipelineFooter = (state, c) => {
  const phases = footerPhases(state);
  if (!phases.length) return null;
  const parts = phases.map((name) => {
    const meta = PHASE_META[name];
    const glyph = statusGlyph(phaseStatus(state, name));

    return `${meta ? meta.emoji : '•'}${glyph}`;
  });

  return kv('Pipeline', parts.join(c.gray(' → ')), c);
};

module.exports = {
  PHASE_ORDER,
  PHASE_META,
  STATUS,
  isNil,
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