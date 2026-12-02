#!/usr/bin/env bash
set -euo pipefail
mkdir -p /tmp/myoquant-mcp-qa
npm run typecheck > /tmp/myoquant-mcp-qa/typecheck.log 2>&1
npm run test:mcp > /tmp/myoquant-mcp-qa/tests.log 2>&1
npm run lint > /tmp/myoquant-mcp-qa/lint.log 2>&1
