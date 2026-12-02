#!/usr/bin/env bash
set -euo pipefail
mkdir -p /tmp/myoquant-mcp-qa
deno check --config supabase/functions/myoquant-mcp/deno.json supabase/functions/myoquant-mcp/index.ts > /tmp/myoquant-mcp-qa/deno.log 2>&1
deno run --allow-env --config supabase/functions/myoquant-mcp/deno.json scripts/qa/smoke-edge.ts >> /tmp/myoquant-mcp-qa/deno.log 2>&1
