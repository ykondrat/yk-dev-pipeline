#!/usr/bin/env bash
set -euo pipefail
# Runs in the empty eval workspace. Builds the shared fixture repo, then the case-specific state.
source "$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)/../fixtures/node-api.sh"
mkdir -p graphify-out
printf "# Graph Report - eval-api\n\n- 12 nodes · 14 edges\n" > graphify-out/GRAPH_REPORT.md
printf "{}" > graphify-out/graph.json
