// Local-only browser fixture. No production data or credentials are used.
import { createServer } from "node:http";
import { fixtureSnapshot, completeThroughWeek } from "../../tests/fixtures";

const state = fixtureSnapshot();
const today = new Date().getDay();
const meso = state.mesocycles[0];
// A six-week block so week 1 is reviewable, week 2 is actionable and deload_now is allowed.
meso.durationWeeks = 6;
meso.volumeProgression = Object.fromEntries(Object.keys(meso.volumeProgression).map(m => [m, [8, 10, 12, 13, 14, 4]])) as typeof meso.volumeProgression;
meso.workouts[0].dayOfWeek = today;
meso.workouts[0].exercises.push({ exerciseId: "bb-back-squat", targetSets: 4, targetReps: 8, sets: [] });
meso.workouts[1].dayOfWeek = (today + 2) % 7;
// Week 1 fully completed, so the weekly review card shows.
completeThroughWeek(state, 1);
for (const r of meso.completedWorkouts ?? []) {
  r.completedAt = Date.now() - 86400000 * 3;
  // A realistic week 1 (8 working sets per exercise) so engine cuts have something to cut from.
  for (const e of r.exercises) e.sets = Array.from({ length: 8 }, () => ({ weight: 60, reps: 10, completed: true }));
}

// QA_SCENARIO=deload: weeks 1 and 2 done, every muscle backed off twice (early-deload banner) and
// joint pain on bench in week 2 (swap-suggested note colour). Review card then covers week 2.
if (process.env.QA_SCENARIO === "deload") {
  completeThroughWeek(state, 2);
  for (const r of meso.completedWorkouts ?? []) {
    r.completedAt = Date.now() - 86400000 * (4 - r.week);
    for (const e of r.exercises) e.sets = Array.from({ length: 8 }, () => ({ weight: 60, reps: 10, completed: true }));
    if (r.week === 2) for (const e of r.exercises) if (e.exerciseId === "bb-flat-bench") e.feedback = { pump: 2, jointFeel: "pain" };
  }
}

const user = { id: "11111111-1111-4111-8111-111111111111", aud: "authenticated", role: "authenticated", email: "qa@example.test", app_metadata: {}, user_metadata: {}, created_at: new Date().toISOString() };
const keys: Record<string, unknown>[] = [{ id: crypto.randomUUID(), name: "Claude", scopes: ["data:read", "plans:write"], createdAt: new Date().toISOString(), expiresAt: new Date(Date.now() + 86400000 * 30).toISOString(), revokedAt: null, lastUsedAt: null, oauthClientId: "mock-client", oauthClientName: "Claude" }];

const p = state.profile!;
const db = {
  profile: { id: user.id, name: p.name, training_age: p.trainingAge, goal: p.goal, available_days: p.availableDays, volume_landmarks: p.volumeLandmarks, diet_phase: p.dietPhase, weight_unit: p.weightUnit } as Record<string, unknown>,
  mesocycles: state.mesocycles.map(m => ({ id: m.id, user_id: user.id, name: m.name, split: m.split, duration_weeks: m.durationWeeks, start_week: m.startWeek, workouts: m.workouts, volume_progression: m.volumeProgression, created_at: new Date(m.createdAt).toISOString(), active: m.active, completed_workouts: m.completedWorkouts, week_workouts: m.weekWorkouts, muscle_priorities: null, report: null })) as Record<string, unknown>[],
  prefs: { user_id: user.id, favorite_exercises: [], custom_splits: [], custom_exercises: [], onboarding_complete: true, active_workout: null } as Record<string, unknown>,
  reviews: [] as Record<string, unknown>[],
  oura: (process.env.QA_OURA === "connected" ? ouraConnection() : null) as Record<string, unknown> | null,
};
const epoch = 0;
const log: { t: number; method: string; path: string; body?: unknown }[] = [];

const rows = (b: unknown) => (Array.isArray(b) ? b : [b]) as Record<string, unknown>[];
function upsert(list: Record<string, unknown>[], items: Record<string, unknown>[], key: string) {
  for (const it of items) { const i = list.findIndex(r => r[key] === it[key]); if (i >= 0) list[i] = { ...list[i], ...it }; else list.push(it); }
}

const server = createServer(async (req, res) => {
  res.setHeader("Access-Control-Allow-Origin", "http://localhost:3129");
  res.setHeader("Access-Control-Allow-Headers", "authorization, apikey, content-type, x-client-info, x-myoquant-epoch, prefer, accept, accept-profile, content-profile, x-supabase-api-version");
  res.setHeader("Access-Control-Allow-Methods", "GET, POST, PATCH, DELETE, OPTIONS");
  if (req.method === "OPTIONS") { res.writeHead(204); res.end(); return; }
  const chunks = []; for await (const chunk of req) chunks.push(chunk);
  const text = Buffer.concat(chunks).toString();
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- QA-only mock, bodies are free-form
  let body: any = {}; try { body = text ? JSON.parse(text) : {}; } catch { body = {}; }
  const url = new URL(req.url!, "http://localhost");
  const path = url.pathname, method = req.method!;
  if (path === "/__log") { res.setHeader("Access-Control-Allow-Origin", "*"); res.setHeader("Content-Type", "application/json"); res.end(JSON.stringify(log)); return; }
  if (method !== "GET") { log.push({ t: Date.now(), method, path, body }); console.log(method, path, text.slice(0, 200)); }
  const wantsRows = /return=representation/.test(String(req.headers.prefer ?? ""));
  let result: unknown; let status = 200;
  const write = (list: Record<string, unknown>[], key: string) => {
    if (method === "PATCH") {
      const id = url.searchParams.get(key === "user_id" ? "user_id" : key)?.replace(/^eq\./, "");
      for (const r of list) if (!id || r[key] === id) Object.assign(r, body);
    } else upsert(list, rows(body), key);
    status = wantsRows ? 200 : 204; result = wantsRows ? list : undefined;
  };
  if (path === "/auth/v1/user") result = user;
  else if (path.endsWith("/agent_epoch")) result = epoch;
  else if (path.endsWith("/agent_list_keys")) result = keys;
  else if (path.endsWith("/agent_revoke_key")) { const key = keys.find(k => k.id === body.p_id); if (key) key.revokedAt = new Date().toISOString(); result = !!key; }
  else if (path.endsWith("/agent_grant_oauth")) result = crypto.randomUUID();
  else if (path.endsWith("/rpc/app_read_state")) result = { version: 1, user_id: user.id, epoch, profile: db.profile, mesocycles: db.mesocycles, preferences: db.prefs };
  else if (path.includes("/auth/v1/oauth/authorizations/")) {
    result = path.endsWith("/consent")
      ? { redirect_url: "http://localhost:3129/done" }
      : { authorization_id: path.split("/").pop(), redirect_uri: "http://localhost:3129/done", client: { id: "mock-client", name: "Claude", uri: "http://localhost:3129", logo_uri: "" }, user: { id: user.id, email: user.email }, scope: "openid" };
  }
  else if (path.endsWith("/profiles")) { if (method === "GET") result = [db.profile]; else { upsertProfile(); } }
  else if (path.endsWith("/mesocycles")) { if (method === "GET") result = db.mesocycles; else if (method === "DELETE") { const id = url.searchParams.get("id")?.replace(/^eq\./, ""); db.mesocycles = db.mesocycles.filter(m => m.id !== id); status = 204; } else write(db.mesocycles, "id"); }
  else if (path.endsWith("/user_preferences")) { if (method === "GET") result = [db.prefs]; else { Object.assign(db.prefs, rows(body)[0]); status = wantsRows ? 200 : 204; result = wantsRows ? [db.prefs] : undefined; } }
  else if (path.endsWith("/weekly_reviews")) {
    if (method === "GET") {
      const mid = url.searchParams.get("mesocycle_id")?.replace(/^eq\./, ""), wk = url.searchParams.get("week")?.replace(/^eq\./, "");
      result = db.reviews.filter(r => (!mid || r.mesocycle_id === mid) && (!wk || String(r.week) === wk));
    } else write(db.reviews, "id");
  }
  else if (path.endsWith("/functions/v1/myoquant-weekly-review")) {
    const next = body.nextWeekWorkouts?.at(-1), ex = next?.exercises?.[0];
    const review = { id: crypto.randomUUID(), mesocycle_id: body.mesocycleId, week: body.week, summary: "Solid week. Chest and quads progressed; recovery looked fine.", proposals: [
      { type: "set_sets", workoutId: next?.workoutId ?? "workout-a", exerciseId: ex?.exerciseId ?? "bb-flat-bench", targetSets: (ex?.targetSets ?? 4) + 1, title: "Add a set of bench press", rationale: "Bench performance trended up, so next week gets one more set." },
      { type: "deload_now", title: "Deload next week", rationale: "Fatigue signals are building; pull the deload forward." },
    ], decisions: {} };
    db.reviews.push(review); log.push({ t: Date.now(), method: "POST", path: "weekly-review-generated" });
    result = review;
  }
  else if (path.endsWith("/functions/v1/myoquant-note-check")) {
    result = { flags: /knee|pain|hurt/i.test(String(body.note ?? "")) && body.muscles?.[0] ? [{ muscle: body.muscles[0], kind: "pain", probability: 0.9 }] : [] };
  }
  else if (path.endsWith("/functions/v1/myoquant-wearables")) {
    // Oura stand-in. "start" sends the lifter to a local page (Back from it exercises the restored-sheet path);
    // "complete" connects. QA_OURA=connected starts connected.
    if (body.action === "start") result = { url: "http://localhost:3129/terms" };
    else if (body.action === "complete") { db.oura = ouraConnection(); result = { connection: db.oura }; }
    else if (body.action === "disconnect") { db.oura = null; result = { ok: true }; }
    else result = { connection: db.oura, days: db.oura ? ouraDays() : [] };
  }
  else result = [];
  function upsertProfile() { Object.assign(db.profile, rows(body)[0]); status = wantsRows ? 200 : 204; result = wantsRows ? [db.profile] : undefined; }
  if (status === 204 || result === undefined) { res.writeHead(status === 200 ? 204 : status); res.end(); return; }
  res.setHeader("Content-Type", "application/json"); res.writeHead(status); res.end(JSON.stringify(result));
});
function ouraConnection() {
  return { id: "oura-conn", provider: "oura", status: "connected", scopes: ["daily", "heartrate"], connectedAt: Date.now(), lastSyncedAt: Date.now() - 5 * 60_000, lastError: null };
}
function ouraDays() {
  const scores = [82, 76, 61, 88, 70, 52, 79];
  return scores.map((score, i) => {
    const d = new Date(Date.now() - (6 - i) * 86_400_000);
    const day = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
    return { day, provider: "oura", readinessScore: score, sleepMinutes: 420, hrvMs: 48, restingHr: 52 };
  });
}
server.listen(3130, "127.0.0.1", () => console.log("Local Supabase browser fixture at 127.0.0.1:3130"));
process.on("SIGTERM", () => server.close());
process.on("SIGINT", () => server.close());
