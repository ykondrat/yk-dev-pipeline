#!/usr/bin/env bash
# Shared fixture: a tiny committed Node/TS API so the orchestrator sees real source code.
# Sourced by each case's scaffold.sh (which runs in the empty eval workspace).
set -euo pipefail

git init -q
git config user.email eval@example.com
git config user.name eval

cat > package.json <<'JSON'
{
  "name": "eval-api",
  "version": "1.0.0",
  "type": "module",
  "scripts": { "test": "node --test", "build": "node -e \"process.exit(0)\"" }
}
JSON

mkdir -p src test
cat > src/server.js <<'JS'
import http from 'node:http';
import { findUserByEmail } from './users.js';

export const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');
  if (req.method === 'GET' && url.pathname === '/users') {
    const user = await findUserByEmail(url.searchParams.get('email'));
    res.writeHead(user ? 200 : 404, { 'content-type': 'application/json' });
    return res.end(JSON.stringify(user ?? { error: 'not found' }));
  }
  res.writeHead(404).end();
});
JS

cat > src/users.js <<'JS'
const USERS = [
  { id: 1, email: 'ann@example.com' },
  { id: 2, email: 'ann+test@example.com' },
];

export const findUserByEmail = async (email) =>
  USERS.find((u) => u.email === decodeURIComponent(email)) ?? null;
JS

cat > test/users.test.js <<'JS'
import { test } from 'node:test';
import assert from 'node:assert';
import { findUserByEmail } from '../src/users.js';

test('finds a user by email', async () => {
  assert.equal((await findUserByEmail('ann@example.com')).id, 1);
});
JS

printf '# eval-api\n\nGET /users?email=… returns the user.\n' > README.md
git add -A
git commit -qm "initial api"