'use strict';

// Behaviour tests for the devpipe CLI. Run: node --test tests/*.test.js
// Each test drives the real CLI in its own throwaway git repo.

const { test, beforeEach, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const DEVPIPE = path.resolve(__dirname, '..', 'scripts', 'devpipe.js');
const SUMMARY = path.resolve(__dirname, '..', 'scripts', 'summary.js');
const GIT_IDENTITY = ['-c', 'user.name=t', '-c', 'user.email=t@example.com'];

let dir;

const git = (...args) => {
  const res = spawnSync('git', [...GIT_IDENTITY, ...args], {
    cwd: dir,
    encoding: 'utf8',
  });
  assert.equal(res.status, 0, res.stderr);
  return res.stdout;
};

const write = (name, text) => {
  const file = path.join(dir, name);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text);
};

const writePackage = (scripts = {}) =>
  write('package.json', JSON.stringify({ name: 'x', scripts }));

const runNode = (script, args, { input = '', env = {} } = {}) =>
  spawnSync(process.execPath, [script, ...args], {
    cwd: dir,
    encoding: 'utf8',
    input,
    env: { ...process.env, ...env },
  });

const devpipe = (args, input = '', env = {}) => {
  const res = runNode(DEVPIPE, args, { input, env });
  return { code: res.status, json: JSON.parse(res.stdout) };
};

const setPhase = (phase, ...pairs) => {
  const res = devpipe(['state', 'set', phase, ...pairs]);
  assert.equal(res.code, 0, JSON.stringify(res.json));
};

const phaseState = (phase) =>
  devpipe(['state', 'get', `phases.${phase}`]).json;

const next = () => devpipe(['next']).json;

const initState = (phases) =>
  devpipe(['state', 'init', '--project', 'x', '--phases', phases]);

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'devpipe-test-'));
  writePackage();
  write('src/a.js', 'module.exports = 1;\n');
  git('init', '-q', '-b', 'main');
  git('add', '.');
  git('commit', '-qm', 'init');
});

afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

// --- fix loop --------------------------------------------------------------

const FIX_LOOPS = [
  { phase: 'code-review', mode: 'fix', file: 'review.md' },
  { phase: 'testing', mode: 'test-fix', file: 'fix-test-plan.md' },
];

const blockPhase = (loop) => {
  initState('implementation,code-review,testing');
  setPhase('implementation', 'status=completed');
  if (loop.phase === 'testing') setPhase('code-review', 'status=completed');
  setPhase(loop.phase, 'status=blocked');
  write(loop.file, '# Fix\n');
};

for (const loop of FIX_LOOPS) {
  test(`${loop.phase}: fix, then re-run, then the next round`, () => {
    blockPhase(loop);
    const first = next();
    assert.equal(first.phase, 'implementation');
    assert.equal(first.mode, loop.mode);
    assert.equal(first.fix_round, 1);

    setPhase(loop.phase, 'fix_round=1');
    setPhase('implementation', 'status=in-progress');
    setPhase('implementation', 'status=completed');
    const rerun = next();
    assert.equal(rerun.action, 'invoke');
    assert.equal(rerun.phase, loop.phase);
    assert.equal(rerun.mode, 'rerun');

    setPhase(loop.phase, 'status=blocked');
    const second = next();
    assert.equal(second.phase, 'implementation');
    assert.equal(second.fix_round, 2);
  });
}

test('an interrupted fix resumes in the same round', () => {
  blockPhase(FIX_LOOPS[0]);
  setPhase('code-review', 'fix_round=3');
  setPhase('implementation', 'status=in-progress');
  const action = next();
  assert.equal(action.action, 'resume');
  assert.equal(action.mode, 'fix');
  assert.equal(action.fix_round, 3);
  assert.equal(action.escalate.model, 'opus');
});

test('a fourth block hits the fix-loop cap', () => {
  blockPhase(FIX_LOOPS[0]);
  setPhase('code-review', 'fix_round=3');
  assert.equal(next().action, 'fix-loop-cap');
});

test('progress notes on a completed implementation keep the block', () => {
  blockPhase(FIX_LOOPS[0]);
  setPhase('implementation', 'changed_files=["src/a.js"]');
  assert.equal(phaseState('code-review').status, 'blocked');
});

// --- state -----------------------------------------------------------------

test('a first phase write without a status starts the phase', () => {
  initState('planning,implementation');
  const patch = JSON.stringify({ tech_stack: { runtime: 'node' } });
  const res = devpipe(['state', 'merge', 'implementation'], patch);
  assert.equal(res.code, 0, JSON.stringify(res.json));
  assert.equal(phaseState('implementation').status, 'in-progress');
});

// --- gate ------------------------------------------------------------------

const startImplementation = () => {
  initState('implementation');
  setPhase('implementation', 'status=in-progress');
};

const runGate = (gate) =>
  devpipe(['gate', gate, '--record', 'implementation']);

test('a final gate that ran nothing fails and is recorded as failed', () => {
  startImplementation();
  const res = runGate('final');
  assert.equal(res.code, 1);
  assert.equal(res.json.ok, false);
  assert.equal(phaseState('implementation').gate_results.at(-1).exit_code, 1);
});

test('a fast gate that ran nothing passes but leaves no evidence', () => {
  startImplementation();
  const res = runGate('fast');
  assert.equal(res.json.ok, true);
  assert.equal(phaseState('implementation').gate_results, undefined);
});

test('a final gate with a passing check is recorded as passed', () => {
  startImplementation();
  writePackage({ test: 'node --version' });
  assert.equal(runGate('final').json.ok, true);
  assert.equal(phaseState('implementation').gate_results.at(-1).exit_code, 0);
});

// --- review-scope ----------------------------------------------------------

const LONG_TEXT = 'line\n'.repeat(600);
const PIPELINE_FILES = [
  'docs/plans/2026-01-02-topic-plan.md',
  'fix-plan.md',
  'pipeline-state.json',
  'plan.md',
  'spec.md',
];

test('review-scope sets pipeline artifacts aside', () => {
  write('src/a.js', 'module.exports = 2;\n');
  for (const file of PIPELINE_FILES) write(file, LONG_TEXT);
  const { json } = devpipe(['review-scope']);
  assert.deepEqual(json.files.map((file) => file.path), ['src/a.js']);
  assert.deepEqual([...json.ignored].sort(), PIPELINE_FILES);
  assert.equal(json.risk, 'low');
});

test('review-scope still counts other docs and nested look-alikes', () => {
  const kept = ['docs/plans/roadmap.md', 'src/plan.md'];
  for (const file of kept) write(file, LONG_TEXT);
  const { json } = devpipe(['review-scope']);
  assert.deepEqual(json.files.map((file) => file.path).sort(), kept);
  assert.equal(json.risk, 'high');
});

// --- review-pack -----------------------------------------------------------

const PAST = new Date(Date.now() - 60000);

const reviewPack = (...flags) => {
  const { code, json } = devpipe(['review-pack', ...flags]);
  assert.equal(code, 0, JSON.stringify(json));
  const text = fs.readFileSync(json.pack, 'utf8');
  fs.rmSync(path.dirname(json.pack), { recursive: true });
  return { json, text };
};

// A script that leaves a trace outside the repo each time it runs.
const withCountedTests = () => {
  const log = `${dir}.log`;
  writePackage({ test: `echo run >> '${log}'` });
  git('add', '.');
  git('commit', '-qm', 'scripts', `--date=${PAST.toISOString()}`);
  const runs = () => {
    if (!fs.existsSync(log)) return 0;
    return fs.readFileSync(log, 'utf8').trim().split('\n').length;
  };
  return { runs, cleanup: () => fs.rmSync(log, { force: true }) };
};

test('review-pack holds the checks and the diff, not the artifacts', () => {
  writePackage({ test: 'node --version' });
  write('src/a.js', 'module.exports = 2;\n');
  write('src/new file.js', 'const added = true;\n');
  write('package-lock.json', '{"secretNoise": 1}\n');
  write('spec.md', 'spec text\n');
  const { json, text } = reviewPack();
  assert.equal(json.checks.ok, true);
  assert.match(text, /- tests: pass/);
  assert.match(text, /^-module\.exports = 1;$/m);
  assert.match(text, /^\+module\.exports = 2;$/m);
  assert.match(text, /^\+const added = true;$/m);
  assert.doesNotMatch(text, /secretNoise|spec text/);
  assert.doesNotMatch(git('status', '--porcelain'), /review-pack/);
});

test('review-pack shows failing checks and still succeeds', () => {
  writePackage({ test: 'echo "Error: boom"; exit 1' });
  const { json, text } = reviewPack();
  assert.equal(json.checks.ok, false);
  assert.match(text, /- tests: FAIL[^]*Error: boom/);
});

test('review-pack follows a rename', () => {
  git('mv', 'src/a.js', 'src/b.js');
  const { json, text } = reviewPack();
  assert.deepEqual(json.files, ['src/b.js']);
  assert.match(text, /rename from src\/a\.js/);
});

test('review-pack reuses a passing gate until the code changes', () => {
  const tests = withCountedTests();
  try {
    write('src/a.js', 'module.exports = 2;\n');
    startImplementation();
    runGate('final');
    assert.equal(tests.runs(), 1);
    fs.utimesSync(path.join(dir, 'src/a.js'), PAST, PAST);
    const ranAt = new Date(Date.now() + 5000).toISOString();
    const entry = { gate: 'final', exit_code: 0, ran_at: ranAt };
    setPhase('implementation', `gate_results=[${JSON.stringify(entry)}]`);
    assert.equal(reviewPack().json.checks.reused, true);
    assert.equal(tests.runs(), 1);

    const later = new Date(Date.now() + 60000);
    fs.utimesSync(path.join(dir, 'src/a.js'), later, later);
    assert.equal(reviewPack().json.checks.reused, false);
    assert.equal(tests.runs(), 2);
  } finally {
    tests.cleanup();
  }
});

test('review-pack --since-review shows only files changed after it', () => {
  write('src/a.js', 'module.exports = 2;\n');
  write('src/fixed.js', 'fixed();\n');
  fs.utimesSync(path.join(dir, 'src/a.js'), PAST, PAST);
  write('review.md', '# Review\n');
  const reviewedAt = new Date(Date.now() - 30000);
  fs.utimesSync(path.join(dir, 'review.md'), reviewedAt, reviewedAt);
  assert.deepEqual(reviewPack('--since-review').json.files, ['src/fixed.js']);
});

// --- plan ------------------------------------------------------------------

const DEPENDS_CASES = [
  { text: 'none', depends: [] },
  { text: '—', depends: [] },
  { text: '1', depends: [1] },
  { text: '1, 2', depends: [1, 2] },
  { text: 'Task 1, Task 2', depends: [1, 2] },
  { text: 'Tasks 3, 4, 5', depends: [3, 4, 5] },
  { text: 'Tasks 3, 4 and 5', depends: [3, 4, 5] },
  { text: 'Tasks 3-5', depends: [3, 4, 5] },
  { text: 'Task 1 (adds 3 tables), Task 2', depends: [1, 2] },
];

for (const { text, depends } of DEPENDS_CASES) {
  test(`plan reads "Depends on: ${text}"`, () => {
    write('plan.md', `### Task 9: x\n- **Depends on**: ${text}\n`);
    assert.deepEqual(devpipe(['plan', 'list']).json[0].depends, depends);
  });
}

// --- stats -----------------------------------------------------------------

const OTHER_PROJECT = '-other-project';

// One turn: a minute of model time, then a command that runs commandMinutes.
const turnEntries = (turn, { effort, startMs, commandMinutes }) => {
  const minute = 60000;
  const at = startMs + turn * (1 + commandMinutes) * minute;
  const stamp = (ms) => new Date(ms).toISOString();
  return [
    {
      type: 'assistant',
      effort,
      timestamp: stamp(at + minute),
      message: {
        id: `m${turn}`,
        model: 'model-x',
        usage: { output_tokens: 1000 },
        content: [{ type: 'tool_use' }],
      },
    },
    {
      type: 'user',
      timestamp: stamp(at + (1 + commandMinutes) * minute),
      message: { content: [{ type: 'tool_result' }] },
    },
  ];
};

const ownProject = () =>
  fs.realpathSync(dir).replace(/[^a-zA-Z0-9]/g, '-');

const runFile = (name, project = ownProject()) =>
  `config/projects/${project}/s1/subagents/${name}.jsonl`;

const writeRun = (name, options = {}) => {
  const {
    agentType = 'dev-pipeline:implementation',
    project = ownProject(),
    prompt = 'Mode: fresh',
    turns = 4,
    effort = 'max',
    day = '2026-12-01',
    commandMinutes = 1,
  } = options;
  const startMs = Date.parse(day);
  const first = {
    type: 'user',
    timestamp: new Date(startMs).toISOString(),
    message: { content: prompt },
  };
  const rest = Array.from({ length: turns }, (_, turn) =>
    turnEntries(turn, { effort, startMs, commandMinutes }),
  ).flat();
  const file = runFile(name, project);
  write(file.replace('.jsonl', '.meta.json'), JSON.stringify({ agentType }));
  write(file, [first, ...rest].map(JSON.stringify).join('\n'));
};

const statsEnv = () => ({ CLAUDE_CONFIG_DIR: path.join(dir, 'config') });

const stats = (...args) => devpipe(['stats', '--json', ...args], '', statsEnv());

test('stats measures time, turns and tokens, one row per effort', () => {
  writeRun('a');
  writeRun('b', { effort: 'high', turns: 3 });
  writeRun('c', { agentType: 'Explore' });
  writeRun('d', { turns: 1 });
  const { json } = stats();
  assert.equal(json.runs, 2);
  assert.deepEqual(json.rows[0], {
    phase: 'implementation',
    effort: 'max',
    model: 'model-x',
    runs: 1,
    median_minutes: 8,
    model_percent: 50,
    median_turns: 4,
    median_output_k: 4,
    total_hours: 0.1,
  });
  assert.equal(json.rows[1].effort, 'high');
});

test('stats leaves out long pauses and separates quick runs', () => {
  writeRun('a', { commandMinutes: 30, prompt: 'Mode: quick\nRequest: x' });
  const [row] = stats().json.rows;
  assert.equal(row.phase, 'implementation (quick)');
  assert.equal(row.median_minutes, 4);
});

test('stats filters by project and date', () => {
  writeRun('a');
  writeRun('b', { project: OTHER_PROJECT, day: '2026-12-20' });
  assert.equal(stats().json.runs, 1);
  assert.equal(stats('--all').json.runs, 2);
  assert.equal(stats('--all', '--since', '2026-12-10').json.runs, 1);
  assert.equal(stats('--since', 'soon').code, 2);
});

test('stats prints a table, or says that there are no runs', () => {
  const print = () => runNode(DEVPIPE, ['stats'], { env: statsEnv() }).stdout;
  assert.match(print(), /No pipeline agent runs/);
  writeRun('a');
  assert.match(print(), /^phase +effort .*\nimplementation +max /);
});

// --- summary hook ----------------------------------------------------------

test('the summary hook stays silent after a quick run', () => {
  initState('implementation');
  setPhase('implementation', 'status=completed');
  const hook = (prompt) => {
    writeRun('a', { prompt });
    const input = JSON.stringify({
      agent_type: 'dev-pipeline:implementation',
      cwd: dir,
      agent_transcript_path: path.join(dir, runFile('a')),
    });
    return runNode(SUMMARY, ['--hook'], { input }).stdout;
  };
  assert.match(hook('Mode: fresh'), /systemMessage/);
  assert.equal(hook('Mode: quick\nRequest: x'), '');
});
