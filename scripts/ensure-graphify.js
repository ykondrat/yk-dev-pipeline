#!/usr/bin/env node
'use strict';

// Ensure the Graphify CLI (`graphify`, PyPI package `graphifyy`) is installed.
// Graphify runs entirely locally (no DB/server). Its only real prerequisites are
// Python >= 3.10 and a Python installer — `uv` covers both (it can fetch a
// compatible Python and install the tool in one step).
//
// Usage:
//   node scripts/ensure-graphify.js            # detect; if missing, plan + confirm + install
//   node scripts/ensure-graphify.js --check    # detect only, never install
//   node scripts/ensure-graphify.js --dry-run  # print the install plan, install nothing
//   node scripts/ensure-graphify.js --yes      # install without the confirm prompt
//   node scripts/ensure-graphify.js --method=uv|pipx|pip
//   node scripts/ensure-graphify.js --json     # print a machine-readable result line
//
// Never uses sudo; all installs are user-space (uv tool / pip --user).

const { spawnSync } = require('node:child_process');
const readline = require('node:readline');
const os = require('node:os');
const path = require('node:path');
const { stdout, stdin } = require('node:process');
const { makeColors, resolveColor } = require('./lib/render');

const argv = process.argv.slice(2);
const has = (f) => argv.includes(f);
const opts = {
  check: has('--check'),
  dryRun: has('--dry-run'),
  yes: has('--yes') || has('-y'),
  json: has('--json'),
  help: has('--help') || has('-h'),
  method: (argv.find((a) => a.startsWith('--method=')) || '').split('=')[1] || null,
};
const c = makeColors(resolveColor({ argv, env: process.env, isTTY: Boolean(stdout.isTTY) }));

const HELP = `ensure-graphify — install/verify the Graphify CLI

Usage: node scripts/ensure-graphify.js [options]

Options:
  --check              Detect only; never install
  --dry-run            Print the install plan; install nothing
  --yes, -y            Proceed without the confirmation prompt
  --method=uv|pipx|pip Force an install method
  --json               Print a machine-readable result line at the end
  --color=auto|always|never
  -h, --help           Show this help
`;

// Build a PATH-augmented env so we can find binaries installed into user bin dirs
// (uv/pip put console scripts in ~/.local/bin, uv itself in ~/.local/bin or ~/.cargo/bin).
const userBins = [
  path.join(os.homedir(), '.local', 'bin'),
  path.join(os.homedir(), '.cargo', 'bin'),
];
const env = {
  ...process.env,
  PATH: [...userBins, process.env.PATH || ''].join(path.delimiter),
};

// Run a command for its output (no streaming). Returns {ok, out, code}.
const probe = (cmd, args = []) => {
  try {
    const r = spawnSync(cmd, args, { encoding: 'utf8', env, timeout: 20000 });
    const out = `${r.stdout || ''}${r.stderr || ''}`.trim();
    return { ok: r.status === 0, out, code: r.status };
  } catch {
    return { ok: false, out: '', code: null };
  }
};

const detectGraphify = () => {
  const r = probe('graphify', ['--version']);
  if (!r.ok) return { found: false, version: null };
  const m = r.out.match(/\d+\.\d+(\.\d+)?/);
  return { found: true, version: m ? m[0] : r.out };
};

const pythonOk = () => {
  for (const py of ['python3', 'python']) {
    const r = probe(py, ['--version']);
    const m = r.ok && r.out.match(/Python\s+(\d+)\.(\d+)/i);
    if (m) {
      const major = Number(m[1]);
      const minor = Number(m[2]);
      const ok = major > 3 || (major === 3 && minor >= 10);
      return { bin: py, version: `${m[1]}.${m[2]}`, ok };
    }
  }
  return { bin: null, version: null, ok: false };
};

// Decide how to install. Returns { method, label, commands: [shell strings], reason } | null.
const choosePlan = (probes) => {
  const { uv, pipx, py, curl } = probes;
  const force = opts.method;

  if ((force === 'uv' || (!force && uv)) && uv) {
    return { method: 'uv', label: 'uv (present)', commands: ['uv tool install graphifyy'] };
  }
  if ((force === 'uv' || !force) && !uv && curl && os.platform() !== 'win32') {
    return {
      method: 'uv',
      label: 'install uv, then uv tool install',
      commands: [
        'curl -LsSf https://astral.sh/uv/install.sh | sh',
        'uv tool install graphifyy',
      ],
      reason: 'uv will fetch a compatible Python if none is present.',
    };
  }
  if ((force === 'pipx' || !force) && pipx && py.ok) {
    return { method: 'pipx', label: 'pipx', commands: ['pipx install graphifyy'] };
  }
  if ((force === 'pip' || !force) && py.ok) {
    return {
      method: 'pip',
      label: 'pip --user',
      commands: [`${py.bin} -m pip install --user graphifyy`],
    };
  }
  return null;
};

const line = (s) => stdout.write(s + '\n');
const finish = (result, exitCode) => {
  if (opts.json) line(JSON.stringify(result));
  process.exit(exitCode);
};

const runShell = (cmd) => {
  line(`\n  ${c.gray('$')} ${c.bold(cmd)}`);
  const r = spawnSync('sh', ['-c', cmd], { stdio: 'inherit', env });
  return r.status === 0;
};

const confirm = (question) =>
  new Promise((resolve) => {
    const rl = readline.createInterface({ input: stdin, output: stdout });
    rl.question(question, (a) => {
      rl.close();
      resolve(/^y(es)?$/i.test((a || '').trim()));
    });
  });

const main = async () => {
  if (opts.help) {
    stdout.write(HELP);
    return;
  }

  line('');
  line(`  ${c.cyan('◆')} ${c.bold('Graphify')} — code knowledge-graph CLI`);

  // 1. Already installed?
  const g = detectGraphify();
  if (g.found) {
    line(`  ${c.green('✅ installed')}  ${c.dim('graphify ' + g.version)}\n`);
    return finish({ installed: true, version: g.version, method: 'present' }, 0);
  }
  line(`  ${c.yellow('◇ not found')}  ${c.dim('(graphify --version failed)')}`);

  // 2. Probe prerequisites.
  const probes = {
    uv: probe('uv', ['--version']).ok,
    pipx: probe('pipx', ['--version']).ok,
    curl: probe('curl', ['--version']).ok,
    py: pythonOk(),
  };
  line('');
  line(`  ${c.gray('Prerequisites')}`);
  line(`    uv       ${probes.uv ? c.green('present') : c.gray('missing')}`);
  line(
    `    python   ${probes.py.ok ? c.green(probes.py.version + ' (>=3.10)') : c.yellow((probes.py.version || 'missing') + ' (need >=3.10)')}`,
  );
  line(`    pipx     ${probes.pipx ? c.green('present') : c.gray('missing')}`);

  if (opts.check) {
    line(`\n  ${c.dim('--check: detection only, nothing installed.')}\n`);
    return finish({ installed: false, version: null, method: null, prerequisites: probes }, 1);
  }

  // 3. Choose an install method.
  const plan = choosePlan(probes);
  if (!plan) {
    line('');
    if (os.platform() === 'win32') {
      line(`  ${c.red('✗')} Automatic install is not supported on Windows here.`);
      line(`  Install uv, then Graphify, in PowerShell:`);
      line(`    ${c.cyan('irm https://astral.sh/uv/install.ps1 | iex')}`);
      line(`    ${c.cyan('uv tool install graphifyy')}`);
    } else {
      line(`  ${c.red('✗')} Cannot install automatically: need Python >=3.10 or curl+uv.`);
      line(`  Install Python 3.10+ (or uv), then run:  ${c.cyan('uv tool install graphifyy')}`);
    }
    line('');
    return finish({ installed: false, version: null, method: null, prerequisites: probes }, 1);
  }

  // 4. Present the plan + confirm.
  line('');
  line(`  ${c.gray('Plan')}  ${c.bold(plan.label)}${plan.reason ? c.dim('  — ' + plan.reason) : ''}`);
  plan.commands.forEach((cmd) => line(`    ${c.gray('$')} ${cmd}`));
  line(`  ${c.dim('User-space install only — no sudo.')}`);

  if (opts.dryRun) {
    line(`\n  ${c.dim('--dry-run: nothing installed.')}\n`);
    return finish({ installed: false, planned: plan.method, commands: plan.commands }, 0);
  }

  let go = opts.yes;
  if (!go) {
    if (stdin.isTTY) {
      go = await confirm(`\n  ${c.cyan('Proceed with install?')} [y/N] `);
    } else {
      line(
        `\n  ${c.yellow('Refusing to install without confirmation.')} Re-run with ${c.cyan('--yes')} ` +
          `(or run it in an interactive terminal).\n`,
      );
      return finish({ installed: false, planned: plan.method, confirmed: false }, 1);
    }
  }
  if (!go) {
    line(`\n  ${c.dim('Cancelled.')}\n`);
    return finish({ installed: false, planned: plan.method, confirmed: false }, 1);
  }

  // 5. Execute.
  for (const cmd of plan.commands) {
    if (!runShell(cmd)) {
      line(`\n  ${c.red('✗ install step failed:')} ${cmd}\n`);
      return finish({ installed: false, method: plan.method, failedStep: cmd }, 1);
    }
  }

  // 6. Post-verify.
  const after = detectGraphify();
  line('');
  if (after.found) {
    line(`  ${c.green('✅ installed')}  ${c.dim('graphify ' + after.version)}`);
    line(`  ${c.dim('Try:')} ${c.cyan('graphify .')}  ${c.dim('then')} ${c.cyan('graphify query "..."')}\n`);
    return finish({ installed: true, version: after.version, method: plan.method }, 0);
  }
  // Installed but not on PATH.
  const toolDir = probe('uv', ['tool', 'dir']).out;
  line(`  ${c.yellow('⚠ installed, but `graphify` is not on your PATH.')}`);
  line(`  Add the tool bin dir to PATH${toolDir ? ` (near ${c.dim(toolDir)})` : ''}, e.g.:`);
  line(`    ${c.cyan('export PATH="$HOME/.local/bin:$PATH"')}`);
  line(`  Or run via uv:  ${c.cyan('uv tool run graphifyy graphify --version')}\n`);
  return finish({ installed: true, onPath: false, method: plan.method }, 0);
};

main().catch((error) => {
  process.stderr.write(`ensure-graphify failed: ${error && error.message ? error.message : error}\n`);
  process.exit(1);
});
