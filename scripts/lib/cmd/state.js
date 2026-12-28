'use strict';

// devpipe state — validated reads and writes of pipeline-state.json.
//
//   devpipe state validate [--file f]           → {ok, errors}
//   devpipe state get [dot.path]                → value
//   devpipe state set <phase|root> k=v [k=v…]
//        → merge fields, validate, write. k.sub=v sets nested keys; k+=v
//        appends to an array; values are JSON when they parse
//   devpipe state merge <phase|root> < json     → deep-merge a JSON object
//                                                 from stdin
//   devpipe state init --project N --phases a,b [--current p]
//                      [--tdd true|false]
//
// Two side effects keep `devpipe next` right:
//   - a phase's first write without a status starts it (in-progress)
//   - implementation set to completed reopens the blocked phase as pending,
//     so the review or test run happens again before another fix round
//
// Every write is validated against pipeline-state.schema.json first and
// refused (exit 1) if invalid — the file on disk is never left in an invalid
// state.

const fs = require('node:fs');
const path = require('node:path');
const { validate } = require('../schema-validate');
const { findStateFile } = require('../state');
const {
  PLUGIN_ROOT,
  UsageError,
  isNil,
  readJson,
  emit,
  emitFailure,
  coerce,
  getPath,
  isoNow,
} = require('../cli-util');

const SCHEMA_FILE = path.join(PLUGIN_ROOT, 'pipeline-state.schema.json');
const PHASES = [
  'brainstorm',
  'investigation',
  'planning',
  'implementation',
  'code-review',
  'testing',
  'documentation',
];
const ROOT_SCOPE = 'root';
// Phases that send work back to implementation when blocked. Testing is
// checked first: a blocked test run wins over a blocked review.
const FIX_LOOPS = [
  { phase: 'testing', mode: 'test-fix', file: 'fix-test-plan.md' },
  { phase: 'code-review', mode: 'fix', file: 'review.md' },
];
const UNKNOWN_VERSION = '0.0.0';
const VERSION_RE = /Current:\s*([0-9.]+[0-9])/;
const ASSIGNMENT_RE = /^([^=+]+)(\+?)=(.*)$/s;
const STDIN_FD = 0;

const loadSchema = () => readJson(SCHEMA_FILE);

const schemaVersion = () => {
  const versionSchema = loadSchema().properties.version || {};
  const match = (versionSchema.description || '').match(VERSION_RE);
  return match ? match[1] : UNKNOWN_VERSION;
};

const stateFileFor = (flags) => {
  if (flags.file) return path.resolve(flags.file);
  return findStateFile(process.cwd()) || path.resolve('pipeline-state.json');
};

const check = (state) => validate(loadSchema(), state);

const isPlainObject = (value) =>
  Boolean(value) && typeof value === 'object' && !Array.isArray(value);

const deepMerge = (base, patch) => {
  const out = isPlainObject(base) ? { ...base } : {};
  for (const key of Object.keys(patch)) {
    const value = patch[key];
    const shouldRecurse = isPlainObject(value) && isPlainObject(out[key]);
    out[key] = shouldRecurse ? deepMerge(out[key], value) : value;
  }
  return out;
};

const appendTo = (existing, value) => [
  ...(Array.isArray(existing) ? existing : []),
  ...[].concat(value),
];

// Returns a copy of node with the assignment applied along assignment.keys.
const applyAssignment = (node, assignment) => {
  const out = isPlainObject(node) ? { ...node } : {};
  const key = assignment.keys[0];
  if (assignment.keys.length > 1) {
    const rest = { ...assignment, keys: assignment.keys.slice(1) };
    out[key] = applyAssignment(out[key], rest);
  } else if (assignment.isAppend) {
    out[key] = appendTo(out[key], assignment.value);
  } else {
    out[key] = assignment.value;
  }
  return out;
};

const parseAssignment = (pair) => {
  const match = pair.match(ASSIGNMENT_RE);
  if (!match) {
    const hint = 'use key=value or key+=value';
    throw new UsageError(`bad assignment "${pair}" — ${hint}`);
  }
  const keys = match[1].split('.');
  return { keys, value: coerce(match[3]), isAppend: match[2] === '+' };
};

const applyAssignments = (node, pairs) =>
  pairs.map(parseAssignment).reduce(applyAssignment, node);

const readStdinPatch = () => {
  try {
    return JSON.parse(fs.readFileSync(STDIN_FD, 'utf8'));
  } catch (error) {
    throw new UsageError(error.message);
  }
};

const isTerminalStatus = (status) =>
  status === 'completed' || status === 'blocked';

// Fill the status and timestamps a writer would otherwise forget.
const withDefaults = (phaseState) => {
  const stamped = { ...phaseState };
  if (!stamped.status) stamped.status = 'in-progress';
  if (stamped.status === 'in-progress' && !stamped.started_at) {
    stamped.started_at = isoNow();
  }
  if (isTerminalStatus(stamped.status) && !stamped.completed_at) {
    stamped.completed_at = isoNow();
  }
  return stamped;
};

const write = (file, state) => {
  const errors = check(state);
  if (errors.length) {
    emitFailure({ ok: false, written: false, errors });
    return false;
  }
  const tmpFile = `${file}.tmp`;
  fs.writeFileSync(tmpFile, JSON.stringify(state, null, 2) + '\n');
  fs.renameSync(tmpFile, file);
  return true;
};

const assertScope = (scope) => {
  if (scope === ROOT_SCOPE || PHASES.includes(scope)) return;
  const known = `use root or ${PHASES.join(', ')}`;
  throw new UsageError(`unknown phase "${scope}" (${known})`);
};

const scopeOf = (state, scope) => {
  if (scope === ROOT_SCOPE) return state;
  return (state.phases || {})[scope] || {};
};

const withScope = (state, scope, node) => {
  if (scope === ROOT_SCOPE) return node;
  const phases = { ...(state.phases || {}) };
  phases[scope] = node;
  return { ...state, phases };
};

// The fix is done, so the phase that asked for it has to run again. Its
// fix_round stays: it counts the rounds towards the cap.
const reopenBlockedPhase = (state) => {
  const phases = state.phases;
  const isBlocked = ({ phase }) =>
    Boolean(phases[phase]) && phases[phase].status === 'blocked';
  const loop = FIX_LOOPS.find(isBlocked);
  if (!loop) return state;
  const reopened = { ...phases[loop.phase], status: 'pending' };
  delete reopened.started_at;
  delete reopened.completed_at;
  return withScope(state, loop.phase, reopened);
};

const runValidate = (ctx) => {
  if (!ctx.state) {
    const errors = ['state file missing or not valid JSON'];
    emitFailure({ ok: false, file: ctx.file, errors });
    return;
  }
  const errors = check(ctx.state);
  emit({ ok: !errors.length, file: ctx.file, errors });
  if (errors.length) process.exitCode = 1;
};

const runGet = (ctx) => {
  if (!ctx.state) {
    emitFailure({ ok: false, error: 'NO_STATE', file: ctx.file });
    return;
  }
  const dotted = ctx.rest[0];
  const value = dotted ? getPath(ctx.state, dotted.split('.')) : ctx.state;
  emit(value === undefined ? null : value);
};

const listFlag = (raw) =>
  String(raw || '')
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean);

const initialState = (flags) => {
  const phases = listFlag(flags.phases);
  const current = flags.current || phases[0];
  const isActive = current && current !== 'complete';
  return {
    project_name: String(flags.project || path.basename(process.cwd())),
    created_at: isoNow(),
    version: schemaVersion(),
    orchestration_mode: 'agents',
    ...(phases.length ? { selected_phases: phases } : {}),
    ...(isNil(flags.tdd) ? {} : { tdd: coerce(String(flags.tdd)) }),
    current_phase: current,
    phases: isActive ? { [current]: { status: 'pending' } } : {},
  };
};

const runInit = (ctx) => {
  if (ctx.state) {
    emitFailure({ ok: false, error: 'STATE_EXISTS', file: ctx.file });
    return;
  }
  const fresh = initialState(ctx.flags);
  if (write(ctx.file, fresh)) emit({ ok: true, file: ctx.file, state: fresh });
};

// setsStatus: this write names the status itself, not only other fields.
const updatedScope = (ctx, scope) => {
  const current = scopeOf(ctx.state, scope);
  if (ctx.action === 'merge') {
    const patch = readStdinPatch();
    const updated = deepMerge(current, patch);
    return { updated, setsStatus: 'status' in patch };
  }
  const pairs = ctx.rest.slice(1);
  const isStatus = (pair) => parseAssignment(pair).keys[0] === 'status';
  return {
    updated: applyAssignments(current, pairs),
    setsStatus: pairs.some(isStatus),
  };
};

const runUpdate = (ctx) => {
  if (!ctx.state) {
    emitFailure({ ok: false, error: 'NO_STATE', file: ctx.file });
    return;
  }
  const scope = ctx.rest[0];
  if (!scope) {
    throw new UsageError(`usage: devpipe state ${ctx.action} <phase|root> …`);
  }
  assertScope(scope);
  const isRoot = scope === ROOT_SCOPE;
  const { updated, setsStatus } = updatedScope(ctx, scope);
  const node = isRoot ? updated : withDefaults(updated);
  const isFixDone =
    scope === 'implementation' && setsStatus && node.status === 'completed';
  const merged = withScope(ctx.state, scope, node);
  if (!write(ctx.file, isFixDone ? reopenBlockedPhase(merged) : merged)) return;
  emit({ ok: true, file: ctx.file, [scope]: isRoot ? undefined : node });
};

const ACTIONS = new Map([
  ['validate', runValidate],
  ['get', runGet],
  ['init', runInit],
  ['set', runUpdate],
  ['merge', runUpdate],
]);

const run = (args) => {
  const action = args._[0];
  const file = stateFileFor(args.flags);
  const ctx = {
    action,
    rest: args._.slice(1),
    flags: args.flags,
    file,
    state: readJson(file),
  };
  const handler = ACTIONS.get(action);
  if (!handler) {
    const usage = 'usage: devpipe state validate|get|set|merge|init …';
    throw new UsageError(usage);
  }
  handler(ctx);
};

module.exports = { run, check, PHASES, FIX_LOOPS };
