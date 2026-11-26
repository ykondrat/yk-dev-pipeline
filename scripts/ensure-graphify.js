#!/usr/bin/env node
'use strict';

// Ensure the Graphify CLI (`graphify`, PyPI package `graphifyy`) is installed.
// Graphify runs entirely locally (no DB/server). Its only real prerequisites
// are Python >= 3.10 and a Python installer — `uv` covers both (it can fetch
// a compatible Python and install the tool in one step).
//
// Usage:
//   node scripts/ensure-graphify.js            # detect; if missing, plan +
//                                              # confirm + install
//   node scripts/ensure-graphify.js --check    # detect only, never install
//   node scripts/ensure-graphify.js --dry-run  # print the plan only
//   node scripts/ensure-graphify.js --yes      # install without the prompt
//   node scripts/ensure-graphify.js --method=uv|pipx|pip
//   node scripts/ensure-graphify.js --json     # machine-readable result line
//
// Never uses sudo; all installs are user-space (uv tool / pip --user).

const { spawnSync } = require('node:child_process');
const readline = require('node:readline');
const os = require('node:os');
const path = require('node:path');
const { stdout, stdin } = require('node:process');
const { makeColors, resolveColor } = require('./lib/render');

const PROBE_TIMEOUT_MS = 20000;
const MIN_PYTHON_MAJOR = 3;
const MIN_PYTHON_MINOR = 10;
const PYTHON_BINS = ['python3', 'python'];
const EXIT_OK = 0;
const EXIT_FAILED = 1;

const argv = process.argv.slice(2);
const hasFlag = (flag) => argv.includes(flag);
const methodArg = argv.find((arg) => arg.startsWith('--method=')) || '';
const opts = {
  check: hasFlag('--check'),
  dryRun: hasFlag('--dry-run'),
  yes: hasFlag('--yes') || hasFlag('-y'),
  json: hasFlag('--json'),
  help: hasFlag('--help') || hasFlag('-h'),
  method: methodArg.split('=')[1] || null,
};
const isTTY = Boolean(stdout.isTTY);
const colors = makeColors(resolveColor({ argv, env: process.env, isTTY }));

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

// PATH-augmented env so binaries installed into user bin dirs are found
// (uv/pip put console scripts in ~/.local/bin, uv itself in ~/.local/bin or
// ~/.cargo/bin).
const USER_BINS = [
  path.join(os.homedir(), '.local', 'bin'),
  path.join(os.homedir(), '.cargo', 'bin'),
];
const env = {
  ...process.env,
  PATH: [...USER_BINS, process.env.PATH || ''].join(path.delimiter),
};

// Run a command for its output (no streaming). Returns { ok, out, code }.
// A throw from spawnSync is reported as a failed probe ({ ok: false }) — the
// caller only needs to know the tool is unusable.
const probe = (cmd, args = []) => {
  const spawnOptions = { encoding: 'utf8', env, timeout: PROBE_TIMEOUT_MS };
  try {
    const result = spawnSync(cmd, args, spawnOptions);
    const out = `${result.stdout || ''}${result.stderr || ''}`.trim();
    return { ok: result.status === 0, out, code: result.status };
  } catch (error) {
    return { ok: false, out: '', code: null };
  }
};

const detectGraphify = () => {
  const result = probe('graphify', ['--version']);
  if (!result.ok) return { found: false, version: null };
  const match = result.out.match(/\d+\.\d+(\.\d+)?/);
  return { found: true, version: match ? match[0] : result.out };
};

const isSupportedPython = (major, minor) =>
  major > MIN_PYTHON_MAJOR ||
  (major === MIN_PYTHON_MAJOR && minor >= MIN_PYTHON_MINOR);

const detectPython = () => {
  for (const bin of PYTHON_BINS) {
    const result = probe(bin, ['--version']);
    const match = result.ok ? result.out.match(/Python\s+(\d+)\.(\d+)/i) : null;
    if (match) {
      const isOk = isSupportedPython(Number(match[1]), Number(match[2]));
      return { bin, version: `${match[1]}.${match[2]}`, ok: isOk };
    }
  }
  return { bin: null, version: null, ok: false };
};

const probePrerequisites = () => ({
  uv: probe('uv', ['--version']).ok,
  pipx: probe('pipx', ['--version']).ok,
  curl: probe('curl', ['--version']).ok,
  py: detectPython(),
});

const UV_INSTALL_URL = 'https://astral.sh/uv/install.sh';

const makePlan = (method, label, commands, reason = null) =>
  ({ method, label, commands, reason });

// Decide how to install. `forcedMethod` (from --method) restricts the
// choice; returns a plan or null when nothing applicable is available.
const choosePlan = (probes, forcedMethod) => {
  const { uv, pipx, py, curl } = probes;
  const allows = (method) => !forcedMethod || forcedMethod === method;
  const canBootstrapUv = curl && os.platform() !== 'win32';
  if (allows('uv') && uv) {
    return makePlan('uv', 'uv (present)', ['uv tool install graphifyy']);
  }
  if (allows('uv') && !uv && canBootstrapUv) {
    const commands = [
      `curl -LsSf ${UV_INSTALL_URL} | sh`,
      'uv tool install graphifyy',
    ];
    const reason = 'uv will fetch a compatible Python if none is present.';
    return makePlan('uv', 'install uv, then uv tool install', commands, reason);
  }
  if (allows('pipx') && pipx && py.ok) {
    return makePlan('pipx', 'pipx', ['pipx install graphifyy']);
  }
  if (allows('pip') && py.ok) {
    const commands = [`${py.bin} -m pip install --user graphifyy`];
    return makePlan('pip', 'pip --user', commands);
  }
  return null;
};

const line = (text) => stdout.write(text + '\n');

const finish = (result, exitCode) => {
  if (opts.json) line(JSON.stringify(result));
  process.exit(exitCode);
};

const runShell = (cmd) => {
  line(`\n  ${colors.gray('$')} ${colors.bold(cmd)}`);
  const result = spawnSync('sh', ['-c', cmd], { stdio: 'inherit', env });
  return result.status === 0;
};

const confirm = (question) =>
  new Promise((resolve) => {
    const rl = readline.createInterface({ input: stdin, output: stdout });
    rl.question(question, (answer) => {
      rl.close();
      resolve(/^y(es)?$/i.test((answer || '').trim()));
    });
  });

const presence = (isPresent) =>
  (isPresent ? colors.green('present') : colors.gray('missing'));

const pythonStatus = (py) => {
  if (py.ok) return colors.green(py.version + ' (>=3.10)');
  return colors.yellow((py.version || 'missing') + ' (need >=3.10)');
};

const printPrerequisites = (probes) => {
  line('');
  line(`  ${colors.gray('Prerequisites')}`);
  line(`    uv       ${presence(probes.uv)}`);
  line(`    python   ${pythonStatus(probes.py)}`);
  line(`    pipx     ${presence(probes.pipx)}`);
};

const printManualInstall = () => {
  line('');
  if (os.platform() === 'win32') {
    const winCross = colors.red('✗');
    line(`  ${winCross} Automatic install is not supported on Windows here.`);
    line('  Install uv, then Graphify, in PowerShell:');
    line(`    ${colors.cyan('irm https://astral.sh/uv/install.ps1 | iex')}`);
    line(`    ${colors.cyan('uv tool install graphifyy')}`);
  } else {
    const cross = colors.red('✗');
    line(
      `  ${cross} Cannot install automatically: need Python >=3.10 or curl+uv.`,
    );
    line(
      '  Install Python 3.10+ (or uv), then run:  ' +
        colors.cyan('uv tool install graphifyy'),
    );
  }
  line('');
};

const printPlan = (plan) => {
  const reason = plan.reason ? colors.dim('  — ' + plan.reason) : '';
  line('');
  line(`  ${colors.gray('Plan')}  ${colors.bold(plan.label)}${reason}`);
  for (const cmd of plan.commands) line(`    ${colors.gray('$')} ${cmd}`);
  line(`  ${colors.dim('User-space install only — no sudo.')}`);
};

const printRefusal = () => {
  line(
    `\n  ${colors.yellow('Refusing to install without confirmation.')} ` +
      `Re-run with ${colors.cyan('--yes')} ` +
      '(or run it in an interactive terminal).\n',
  );
};

// --yes skips the prompt; a non-interactive stdin refuses rather than
// installing unattended.
const isInstallConfirmed = async () => {
  if (opts.yes) return true;
  if (!stdin.isTTY) {
    printRefusal();
    return false;
  }
  const question = `\n  ${colors.cyan('Proceed with install?')} [y/N] `;
  const isAccepted = await confirm(question);
  if (!isAccepted) line(`\n  ${colors.dim('Cancelled.')}\n`);
  return isAccepted;
};

// Runs every plan step; returns the failed command, or null on success.
const runPlan = (plan) => {
  for (const cmd of plan.commands) {
    if (!runShell(cmd)) return cmd;
  }
  return null;
};

const printInstalled = (version) => {
  const label = colors.dim('graphify ' + version);
  line(`  ${colors.green('✅ installed')}  ${label}`);
};

const printTryHint = () => {
  const update = colors.cyan('graphify update .');
  const query = colors.cyan('graphify query "..."');
  const tryLabel = colors.dim('Try:');
  line(`  ${tryLabel} ${update}  ${colors.dim('then')} ${query}\n`);
};

const printPathHint = () => {
  const toolDir = probe('uv', ['tool', 'dir']).out;
  const near = toolDir ? ` (near ${colors.dim(toolDir)})` : '';
  const warning = '⚠ installed, but `graphify` is not on your PATH.';
  line(`  ${colors.yellow(warning)}`);
  line(`  Add the tool bin dir to PATH${near}, e.g.:`);
  line(`    ${colors.cyan('export PATH="$HOME/.local/bin:$PATH"')}`);
  const uvRun = colors.cyan('uv tool run graphifyy graphify --version');
  line(`  Or run via uv:  ${uvRun}\n`);
};

const verifyInstall = (plan) => {
  const after = detectGraphify();
  const method = plan.method;
  line('');
  if (after.found) {
    printInstalled(after.version);
    printTryHint();
    return finish({ installed: true, version: after.version, method }, EXIT_OK);
  }
  printPathHint();
  return finish({ installed: true, onPath: false, method }, EXIT_OK);
};

const installWithPlan = async (plan) => {
  const { method, commands } = plan;
  printPlan(plan);
  if (opts.dryRun) {
    line(`\n  ${colors.dim('--dry-run: nothing installed.')}\n`);
    return finish({ installed: false, planned: method, commands }, EXIT_OK);
  }
  if (!(await isInstallConfirmed())) {
    const result = { installed: false, planned: method, confirmed: false };
    return finish(result, EXIT_FAILED);
  }
  const failedStep = runPlan(plan);
  if (failedStep) {
    line(`\n  ${colors.red('✗ install step failed:')} ${failedStep}\n`);
    const result = { installed: false, method, failedStep };
    return finish(result, EXIT_FAILED);
  }
  return verifyInstall(plan);
};

const notInstalledResult = (probes) =>
  ({ installed: false, version: null, method: null, prerequisites: probes });

const printHeader = () => {
  const title = colors.bold('Graphify');
  line('');
  line(`  ${colors.cyan('◆')} ${title} — code knowledge-graph CLI`);
};

const finishAlreadyInstalled = (version) => {
  printInstalled(version);
  line('');
  return finish({ installed: true, version, method: 'present' }, EXIT_OK);
};

const printNotFound = () => {
  const detail = colors.dim('(graphify --version failed)');
  line(`  ${colors.yellow('◇ not found')}  ${detail}`);
};

const main = async () => {
  if (opts.help) {
    stdout.write(HELP);
    return;
  }
  printHeader();
  const graphify = detectGraphify();
  if (graphify.found) return finishAlreadyInstalled(graphify.version);
  printNotFound();
  const probes = probePrerequisites();
  printPrerequisites(probes);
  if (opts.check) {
    line(`\n  ${colors.dim('--check: detection only, nothing installed.')}\n`);
    return finish(notInstalledResult(probes), EXIT_FAILED);
  }
  const plan = choosePlan(probes, opts.method);
  if (!plan) {
    printManualInstall();
    return finish(notInstalledResult(probes), EXIT_FAILED);
  }
  return installWithPlan(plan);
};

main().catch((error) => {
  const message = error && error.message ? error.message : error;
  process.stderr.write(`ensure-graphify failed: ${message}\n`);
  process.exit(EXIT_FAILED);
});
