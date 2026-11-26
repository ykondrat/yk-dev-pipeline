'use strict';

// devpipe stack — detect the project's JS/TS stack from package.json,
// lockfiles and config files, so agents don't read them to figure it out.
//   → {runtime, package_manager, module, typescript, framework[],
//      test_runner, lint, format, db[], scripts:{build,lint,test,typecheck}}

const fs = require('node:fs');
const path = require('node:path');
const { readJson, readText, emit, emitFailure } = require('../cli-util');

const DEFAULT_PACKAGE_MANAGER = 'npm';
const LOCKFILE_MANAGERS = [
  { file: 'pnpm-lock.yaml', manager: 'pnpm' },
  { file: 'yarn.lock', manager: 'yarn' },
  { file: 'bun.lockb', manager: 'bun' },
  { file: 'bun.lock', manager: 'bun' },
];
const NODE_VERSION_FILES = ['.nvmrc', '.node-version'];
const FRAMEWORK_PACKAGES = [
  'next',
  'react',
  'vue',
  'nuxt',
  'svelte',
  '@sveltejs/kit',
  'express',
  'fastify',
  'hono',
  'koa',
  '@nestjs/core',
];
const E2E_PACKAGES = ['@playwright/test', 'cypress'];
const DB_PACKAGES = [
  'prisma',
  '@prisma/client',
  'drizzle-orm',
  'typeorm',
  'pg',
  'mysql2',
  'mongoose',
  'mongodb',
  'ioredis',
  'redis',
  'better-sqlite3',
];
const LINTERS = [
  { dependency: '@biomejs/biome', tool: 'biome' },
  { dependency: 'eslint', tool: 'eslint' },
];
const FORMATTERS = [
  { dependency: 'prettier', tool: 'prettier' },
  { dependency: '@biomejs/biome', tool: 'biome' },
];
const TS_STRICT_RE = /"strict"\s*:\s*true/;

const hasFile = (dir, name) => fs.existsSync(path.join(dir, name));

const detectPackageManager = (dir, pkg) => {
  if (pkg.packageManager) return String(pkg.packageManager).split('@')[0];
  const lock = LOCKFILE_MANAGERS.find((entry) => hasFile(dir, entry.file));
  return lock ? lock.manager : DEFAULT_PACKAGE_MANAGER;
};

const detectRuntimeVersion = (dir, pkg) => {
  if (pkg.engines && pkg.engines.node) return pkg.engines.node;
  const readPinned = (name) => readText(path.join(dir, name));
  const texts = NODE_VERSION_FILES.map(readPinned);
  const pinned = (texts.find(Boolean) || '').trim();
  return pinned || null;
};

const detectTestRunner = (deps, testScript) => {
  if ('vitest' in deps || /vitest/.test(testScript)) return 'vitest';
  if ('jest' in deps || /jest/.test(testScript)) return 'jest';
  if ('mocha' in deps) return 'mocha';
  if (/node\s+--test/.test(testScript)) return 'node:test';
  return null;
};

const pickTool = (deps, candidates) => {
  const found = candidates.find((candidate) => candidate.dependency in deps);
  return found ? found.tool : null;
};

const firstScript = (scripts, names) =>
  names.find((name) => scripts[name]) || null;

const detectScripts = (scripts) => ({
  build: firstScript(scripts, ['build']),
  lint: firstScript(scripts, ['lint']),
  test: firstScript(scripts, ['test']),
  typecheck: firstScript(scripts, ['typecheck', 'type-check']),
});

const detect = (dir = process.cwd()) => {
  const pkg = readJson(path.join(dir, 'package.json'));
  if (!pkg) return { ok: false, error: 'NO_PACKAGE_JSON' };
  const deps = { ...(pkg.dependencies || {}), ...(pkg.devDependencies || {}) };
  const present = (names) => names.filter((name) => name in deps);
  const packageManager = detectPackageManager(dir, pkg);
  const tsconfig = readText(path.join(dir, 'tsconfig.json'));
  const scripts = pkg.scripts || {};
  const isBun = 'bun-types' in deps || packageManager === 'bun';
  return {
    ok: true,
    runtime: isBun ? 'bun' : 'node',
    runtime_version: detectRuntimeVersion(dir, pkg),
    package_manager: packageManager,
    module: pkg.type === 'module' ? 'esm' : 'commonjs',
    typescript: Boolean(tsconfig || 'typescript' in deps),
    ts_strict: tsconfig ? TS_STRICT_RE.test(tsconfig) : null,
    framework: present(FRAMEWORK_PACKAGES),
    test_runner: detectTestRunner(deps, scripts.test || ''),
    e2e: present(E2E_PACKAGES),
    lint: pickTool(deps, LINTERS),
    format: pickTool(deps, FORMATTERS),
    db: present(DB_PACKAGES),
    scripts: detectScripts(scripts),
  };
};

const run = () => {
  const result = detect();
  if (result.ok) emit(result);
  else emitFailure(result);
};

module.exports = { run, detect };
