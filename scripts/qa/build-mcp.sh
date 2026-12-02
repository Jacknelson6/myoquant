#!/usr/bin/env bash
set -euo pipefail
mkdir -p /tmp/myoquant-mcp-qa
NEXT_PUBLIC_SUPABASE_URL=http://127.0.0.1:3130 NEXT_PUBLIC_SUPABASE_ANON_KEY=local-qa-only npm run build > /tmp/myoquant-mcp-qa/build.log 2>&1
