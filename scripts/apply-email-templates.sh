#!/usr/bin/env bash
# Install the branded auth emails (supabase/templates/*.html) on a hosted Supabase project.
# Usage: SUPABASE_ACCESS_TOKEN=sbp_... bash scripts/apply-email-templates.sh PROJECT_REF [--apply]
# Without --apply it prints what would change. Subjects come from supabase/config.toml.
set -euo pipefail
ref="${1:?project ref}"; mode="${2:-}"
: "${SUPABASE_ACCESS_TOKEN:?set SUPABASE_ACCESS_TOKEN (Supabase dashboard > Account > Access tokens)}"
root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
body=$(python3 - "$root" <<'PY'
import json, re, sys, pathlib
root = pathlib.Path(sys.argv[1])
cfg = (root / "supabase/config.toml").read_text()
out = {}
for kind in ["confirmation", "recovery", "magic_link", "email_change", "invite", "reauthentication"]:
    m = re.search(r'\[auth\.email\.template\.%s\]\s*\nsubject = "([^"]+)"' % kind, cfg)
    out[f"mailer_subjects_{kind}"] = m.group(1)
    out[f"mailer_templates_{kind}_content"] = (root / f"supabase/templates/{kind}.html").read_text()
print(json.dumps(out))
PY
)
if [[ "$mode" != "--apply" ]]; then
  echo "$body" | python3 -c 'import json,sys; d=json.load(sys.stdin); [print(k, len(v) if "content" in k else v) for k,v in d.items()]'
  echo "Dry run. Re-run with --apply to install on $ref."
  exit 0
fi
curl -fsS -X PATCH "https://api.supabase.com/v1/projects/$ref/config/auth" \
  -H "Authorization: Bearer $SUPABASE_ACCESS_TOKEN" -H "content-type: application/json" -d "$body" >/dev/null
echo "Installed 6 email templates on $ref."
