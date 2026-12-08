import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { PGlite, type Transaction } from "@electric-sql/pglite";
import { prepareChange } from "../src/lib/agents/domain.ts";
import { scopes } from "../src/lib/agents/schema.ts";
import type { Patch, PreparedChange, Preview, Snapshot } from "../src/lib/agents/types.ts";
import { fixtureSnapshot, NOW } from "./fixtures.ts";

export const USER_A = "11111111-1111-4111-8111-111111111111";
export const USER_B = "22222222-2222-4222-8222-222222222222";
export const hashToken = (token: string) => createHash("sha256").update(token).digest("hex");
export interface Actor { role: "anon" | "authenticated" | "service_role"; userId?: string; epoch?: string; clientId?: string }
export const service: Actor = { role: "service_role" };
export const owner = (userId = USER_A, epoch?: string): Actor => ({ role: "authenticated", userId, epoch });
/** An owner session authenticated by a third-party OAuth client token (JWT carries client_id). */
export const oauthClient = (clientId = "client-1", userId = USER_A): Actor => ({ role: "authenticated", userId, clientId });

export const MIGRATIONS = ["20260316000000_baseline_schema.sql", "20260401_add_active_workout.sql", "20260909000000_agent_mcp.sql", "20260910000000_app_cloud_snapshot.sql", "20261116200000_agent_oauth.sql", "20261116210000_oauth_token_guards.sql", "20261116300000_weekly_reviews.sql", "20261116310000_weekly_review_attempts.sql", "20261116320000_note_check_attempts.sql", "20261201000000_active_workout_no_revision.sql", "20261201000100_prune_agent_history.sql", "20261202000000_mesocycle_training_state.sql", "20261202100000_delete_my_data.sql", "20261203000000_profile_auto_progression.sql", "20261205000000_progress_seen.sql", "20261206190000_wearables_oura.sql", "20261207000000_profile_notes.sql", "20261207200000_profile_goals.sql", "20261208000000_plan_shares.sql", "20261209000000_agent_shared_rows.sql", "20261210000000_database_tuneup.sql", "20261211100000_cleanup_and_delete.sql", "20261211200000_agent_workout_note.sql", "20261212000000_agent_share_links.sql", "20261213000000_agent_fast_reads.sql", "20261214000000_agent_ai_reads.sql", "20261215000000_agent_call_limits.sql", "20261216000000_review_fixes.sql", "20261217000000_agent_review_decisions.sql", "20261218000000_rest_checkins.sql", "20261218100000_recovering_well.sql", "20261218200000_agent_rest_checkins.sql", "20261218300000_profile_comparison_fields.sql", "20261218400000_day_schedule.sql", "20261219000000_wake_me_up.sql"];

/** Applies every migration, or only those before `stopBefore` (used to seed legacy rows ahead of a migration). */
export async function openDatabase(stopBefore?: string): Promise<PGlite> {
  const db = new PGlite();
  await db.exec(`
    create role anon nologin;
    create role authenticated nologin;
    create role service_role nologin bypassrls;
    create schema auth;
    create table auth.users(id uuid primary key);
    create function auth.uid() returns uuid language sql stable as $$
      select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid;
    $$;
    create function auth.jwt() returns jsonb language sql stable as $$
      select coalesce(nullif(current_setting('request.jwt.claims', true), ''), '{}')::jsonb
    $$;
    create function auth.role() returns text language sql stable as $$
      select nullif(current_setting('request.jwt.claim.role', true), '');
    $$;
    grant usage on schema public, auth to anon, authenticated, service_role;
    -- Supabase's own default privileges: every new table, function and sequence in public is granted to all three
    -- API roles, so a migration that forgets a revoke is caught by the privilege tests exactly as it would be in production.
    alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
    alter default privileges in schema public grant all on functions to anon, authenticated, service_role;
    alter default privileges in schema public grant all on sequences to anon, authenticated, service_role;
  `);
  if (stopBefore !== undefined && !MIGRATIONS.includes(stopBefore)) throw new Error(`Unknown migration ${stopBefore}`);
  for (const file of stopBefore === undefined ? MIGRATIONS : MIGRATIONS.slice(0, MIGRATIONS.indexOf(stopBefore))) {
    await applyMigration(db, file);
  }
  return db;
}

export async function applyMigration(db: PGlite, file: string): Promise<void> {
  await db.exec(await readFile(new URL(`../supabase/migrations/${file}`, import.meta.url), "utf8"));
}

export async function asActor<T>(db: PGlite, actor: Actor, work: (tx: Transaction) => Promise<T>): Promise<T> {
  return db.transaction(async tx => {
    await tx.exec(`set local role ${actor.role}`);
    await tx.query("select set_config('request.jwt.claim.sub', $1, true), set_config('request.jwt.claim.role', $2, true), set_config('request.headers', $3, true), set_config('request.jwt.claims', $4, true)", [actor.userId ?? "", actor.role, JSON.stringify(actor.epoch === undefined ? {} : { "x-myoquant-epoch": actor.epoch }), JSON.stringify({ ...(actor.userId ? { sub: actor.userId } : {}), role: actor.role, ...(actor.clientId ? { client_id: actor.clientId } : {}) })]);
    return work(tx);
  });
}

export async function rpc<T>(db: PGlite, actor: Actor, name: string, args: unknown[] = []): Promise<T> {
  if (!/^agent_[a-z_]+$/.test(name) && name !== "app_read_state" && name !== "delete_my_data") throw new Error("Unexpected test RPC name");
  return asActor(db, actor, async tx => (await tx.query<{ result: T }>(`select public.${name}(${args.map((_, i) => `$${i + 1}`).join(",")}) as result`, args)).rows[0].result);
}

export async function resetDatabase(db: PGlite): Promise<void> {
  await db.exec("truncate table auth.users cascade");
  await db.query("insert into auth.users(id) values ($1), ($2)", [USER_A, USER_B]);
  const fixture = fixtureSnapshot();
  for (const [userId, mesoId, name] of [[USER_A, "meso-a", "Alex"], [USER_B, "meso-b", "Blair"]]) {
    const profile = fixture.profile!, meso = fixture.mesocycles[0];
    await db.query("insert into public.profiles(id,name,training_age,goal,available_days,volume_landmarks,diet_phase,weight_unit) values ($1,$2,$3,$4,$5,$6,$7,$8)", [userId, name, profile.trainingAge, profile.goal, profile.availableDays, JSON.stringify(profile.volumeLandmarks), profile.dietPhase, profile.weightUnit]);
    await db.query("insert into public.user_preferences(user_id,onboarding_complete) values ($1,true)", [userId]);
    await db.query("insert into public.mesocycles(id,user_id,name,split,duration_weeks,start_week,workouts,volume_progression,active,created_at) values ($1,$2,$3,$4,$5,$6,$7,$8,true,to_timestamp($9))", [mesoId, userId, meso.name, meso.split, meso.durationWeeks, meso.startWeek, JSON.stringify(meso.workouts), JSON.stringify(meso.volumeProgression), NOW / 1000]);
  }
}

/** Mints a credential the way production does: an OAuth grant. `clientId` distinguishes grants for one user. */
export async function createKey(db: PGlite, userId = USER_A, clientId = "primary", requestedScopes: readonly string[] = scopes): Promise<{ id: string; hash: string }> {
  const id = await rpc<string>(db, owner(userId), "agent_grant_oauth", [clientId, clientId, [...requestedScopes]]);
  const hash = await rpc<string>(db, service, "agent_grant_hash", [userId, clientId]);
  return { id, hash };
}

export const readState = (db: PGlite, hash: string) => rpc<Snapshot>(db, service, "agent_read_state", [hash]);

export async function previewOperation(db: PGlite, hash: string, operation: unknown): Promise<Preview> {
  const snapshot = await readState(db, hash);
  return rpc(db, service, "agent_prepare", [hash, snapshot.revision, JSON.stringify(prepareChange(snapshot, operation, NOW))]);
}

export interface Applied { auditId: string; revision: number; summary: string; replayed: boolean }
export const applyPreview = (db: PGlite, hash: string, preview: Pick<Preview, "id">, key = "request-0001", recoveringWell?: boolean) =>
  rpc<Applied>(db, service, "agent_apply", recoveringWell === undefined ? [hash, preview.id, key] : [hash, preview.id, key, recoveringWell]);

export async function previewPatch(db: PGlite, hash: string, patch: Patch, inverse: Patch = {}, undoable = true): Promise<Preview> {
  const snapshot = await readState(db, hash);
  const change: PreparedChange = { action: "test_boundary", scope: "settings:write", patch, inverse, undoable, summary: "Exercise the database transaction boundary", warnings: [], diff: [] };
  return rpc(db, service, "agent_prepare", [hash, snapshot.revision, JSON.stringify(change)]);
}
