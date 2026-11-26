#!/usr/bin/env bash
set -euo pipefail
# Runs in the empty eval workspace. Builds the shared fixture repo, then the case-specific state.
source "$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)/../fixtures/node-api.sh"
