#!/usr/bin/env bash
set -euo pipefail

# Existing hosted projects may have a different baseline migration history.
# Fetch that history into an isolated directory and append only this feature.
project_ref="${1:-}"
mode="${2:---dry-run}"
if [[ ! "$project_ref" =~ ^[a-z]{20}$ ]] || [[ "$mode" != "--dry-run" && "$mode" != "--apply" ]] || [[ $# -gt 2 ]]; then
  echo "Usage: bash scripts/deploy-mcp-database.sh PROJECT_REF [--dry-run|--apply]" >&2
  exit 2
fi
repo_dir="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
migrations=("20260909000000_agent_mcp.sql" "20260910000000_app_cloud_snapshot.sql" "20261116200000_agent_oauth.sql" "20261116210000_oauth_token_guards.sql" "20261116300000_weekly_reviews.sql" "20261116310000_weekly_review_attempts.sql" "20261116320000_note_check_attempts.sql" "20261201000000_active_workout_no_revision.sql" "20261201000100_prune_agent_history.sql" "20261202000000_mesocycle_training_state.sql" "20261202100000_delete_my_data.sql" "20261203000000_profile_auto_progression.sql" "20261205000000_progress_seen.sql" "20261206190000_wearables_oura.sql" "20261207000000_profile_notes.sql" "20261218300000_profile_comparison_fields.sql" "20261218400000_day_schedule.sql")
release_dir="$(mktemp -d "${TMPDIR:-/tmp}/myoquant-migration.XXXXXX")"
trap 'rm -rf "$release_dir"' EXIT
mkdir -p "$release_dir/supabase/migrations"
printf 'project_id = "myoquant-mcp-release"\n' > "$release_dir/supabase/config.toml"
cli=(npx --yes supabase@2.117.0 --workdir "$release_dir")

"${cli[@]}" migration fetch --project-ref "$project_ref"
pending=0
for migration in "${migrations[@]}"; do
  # Match on the name after the timestamp: a migration applied by hand can be recorded under another version.
  recorded=("$release_dir"/supabase/migrations/*_"${migration#*_}")
  if [[ ! -f "${recorded[0]}" ]]; then
    cp "$repo_dir/supabase/migrations/$migration" "$release_dir/supabase/migrations/$migration"
    pending=$((pending + 1))
  fi
done
if [[ "$pending" -eq 0 ]]; then
  echo "Every app migration is already recorded for this project."
  exit 0
fi
"${cli[@]}" db push --dry-run --skip-vault --project-ref "$project_ref"
if [[ "$mode" == "--apply" ]]; then
  "${cli[@]}" db push --yes --skip-vault --project-ref "$project_ref"
fi
