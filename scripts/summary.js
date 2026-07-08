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
//
// Flags: --all  --cwd <dir>  --color=auto|always|never  --ascii  --no-artifacts  --help
//
// Color renders in a real terminal (TTY). When piped/captured it auto-disables
// (clean emoji/plain text) unless --color=always / FORCE_COLOR is set.

const path = require('node:path');
const { stdout } = require('node:process');

const render = require('./lib/render');
const { findStateFile, loadState } = require('./lib/state');
const artifactParsers = require('./lib/artifacts');

const RENDERERS = {
  brainstorm: require('./lib/phases/brainstorm'),
  investigation: require('./lib/phases/investigation'),
  planning: require('./lib/phases/planning'),
  implementation: require('./lib/phases/implementation'),
  'code-review': require('./lib/phases/code-review'),
  testing: require('./lib/phases/testing'),
  documentation: require('./lib/phases/documentation'),
};

const HELP = `pipeline work-summary

Usage: node scripts/summary.js [phase] [options]

Arguments:
  phase                 One of: ${render.PHASE_ORDER.join(', ')}
                        (default: the state's current_phase)

Options:
  --all                 Summarize every phase present in pipeline-state.json
  --cwd <dir>           Directory to search for pipeline-state.json (default: cwd)
  --color=auto|always|never   Color mode (default: auto — color only in a TTY)
  --ascii               Use ASCII box characters instead of Unicode
  --no-artifacts        Render from pipeline-state.json only (skip parsing .md files)
  -h, --help            Show this help
`;

const parseArgs = (argv) => {
  const opts = { phase: null, all: false, cwd: null, ascii: false, artifacts: true, help: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--all') opts.all = true;
    else if (a === '--ascii') opts.ascii = true;
    else if (a === '--no-artifacts') opts.artifacts = false;
    else if (a === '-h' || a === '--help') opts.help = true;
    else if (a === '--cwd') opts.cwd = argv[++i];
    else if (a.startsWith('--cwd=')) opts.cwd = a.slice('--cwd='.length);
    else if (a.startsWith('--color')) {
      /* handled by render.resolveColor */
    } else if (!a.startsWith('-') && !opts.phase) opts.phase = a;
  }
  return opts;
};

const loadArtifacts = (phase, ps, dir) => {
  const { readArtifact } = artifactParsers;
  const find = (re) => (Array.isArray(ps.outputs) ? ps.outputs.find((f) => re.test(f)) : null);
  const out = {};
  if (phase === 'brainstorm') out.spec = artifactParsers.parseSpec(readArtifact(dir, 'spec.md'));
  else if (phase === 'investigation') {
    out.investigation = artifactParsers.parseInvestigation(
      readArtifact(dir, find(/investigation.*\.md$/i) || ''),
    );
  } else if (phase === 'planning') out.plan = artifactParsers.parsePlan(readArtifact(dir, 'plan.md'));
  else if (phase === 'code-review') {
    out.review = artifactParsers.parseReview(readArtifact(dir, 'review.md'));
    out.fixPlan = artifactParsers.parseFixPlan(readArtifact(dir, 'fix-plan.md'));
  } else if (phase === 'testing') {
    out.testReport = artifactParsers.parseTestReport(readArtifact(dir, 'test-report.md'));
  } else if (phase === 'documentation') {
    out.docReport = artifactParsers.parseDocReport(readArtifact(dir, 'doc-report.md'));
  }
  return out;
};

const renderPhase = (phase, state, dir, c, opts) => {
  const meta = render.PHASE_META[phase];
  const ps = (state.phases && state.phases[phase]) || {};
  const status = ps.status || 'pending';

  // Header line: emoji  LABEL  ·  status badge  ·  duration  ·  (phase suffix)
  let head = `${meta.emoji}  ${c.bold(c[meta.color](meta.label.toUpperCase()))}`;
  head += `  ${c.gray('·')}  ${render.statusBadge(status, c)}`;
  const dur = render.phaseDuration(state, phase);
  if (dur) head += `  ${c.gray('·')}  ${c.dim(dur)}`;

  let body = [];
  if (status === 'pending') {
    body = [render.kv('', c.dim('not run yet'), c)];
  } else {
    const artifacts = opts.artifacts ? loadArtifacts(phase, ps, dir) : {};
    const r = RENDERERS[phase](ps, { c, artifacts, state });
    if (r.headSuffix) head += `  ${c.gray('·')}  ${r.headSuffix}`;
    body = r.lines || [];
  }

  const out = [''];
  out.push(...render.header(head, { c, colorName: meta.color, ascii: opts.ascii }));
  out.push(...body);
  return out;
};

const main = () => {
  const argv = process.argv.slice(2);
  const opts = parseArgs(argv);

  if (opts.help) {
    stdout.write(HELP);
    return;
  }

  const c = render.makeColors(
    render.resolveColor({ argv, env: process.env, isTTY: Boolean(stdout.isTTY) }),
  );

  const stateFile = findStateFile(opts.cwd);
  const state = loadState(stateFile);
  if (!state) {
    stdout.write(
      `\n  ${c.yellow('◇')}  No ${c.bold('pipeline-state.json')} found${opts.cwd ? ` under ${opts.cwd}` : ''}.\n` +
        `     Run a pipeline phase first, or pass ${c.cyan('--cwd <dir>')}.\n\n`,
    );
    return;
  }
  const dir = path.dirname(stateFile);

  // Resolve which phases to render.
  let phases;
  if (opts.all) {
    const order = render.PHASE_ORDER;
    phases = order.filter((p) => state.phases && state.phases[p]);
    if (!phases.length) phases = order.filter((p) => (state.selected_phases || []).includes(p));
  } else {
    const target = opts.phase || state.current_phase;
    if (!target || !render.PHASE_META[target]) {
      stdout.write(
        `\n  ${c.red('✗')}  Unknown phase ${c.bold(String(target))}.\n` +
          `     Expected one of: ${render.PHASE_ORDER.join(', ')}\n\n`,
      );
      return;
    }
    phases = [target];
  }

  const lines = [];
  for (const p of phases) lines.push(...renderPhase(p, state, dir, c, opts));

  const footer = render.pipelineFooter(state, c);
  if (footer) lines.push('', footer);
  lines.push('');

  stdout.write(lines.join('\n') + '\n');
};

try {
  main();
} catch (error) {
  process.stderr.write(`summary failed: ${error && error.message ? error.message : error}\n`);
  process.exit(1);
}