#!/usr/bin/env bash
set -euo pipefail
# Runs in the empty eval workspace. Builds the shared fixture repo, then the case-specific state.
source "$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)/../fixtures/node-api.sh"
cat > src/search.js <<'JS'
import { exec } from 'node:child_process';

// Search the log files for a user-supplied term.
export const searchLogs = (term) =>
  new Promise((resolve, reject) => {
    exec(`grep -r ${term} ./logs`, (err, stdout) => (err ? reject(err) : resolve(stdout)));
  });
JS
