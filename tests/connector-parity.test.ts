// The parity guard (#74): every action the app can take has a matching connector action or tool, or is listed here
// as an intentional exclusion with its reason. The app's actions are read from its source, so a new store action,
// outbox write, database call or edge function call fails this test until it gets a connector match or a reason.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { operationSchema, type Operation } from "../src/lib/agents/schema.ts";
import { TOOLS, type ToolName } from "../src/lib/agents/server.ts";

type Action = Operation["action"];
type Match = { actions?: Action[]; tools?: ToolName[] } | { excluded: string };
const ADR4 = "ADR 0004: wearable readings and settings stay between the app and the server; they never reach an AI.";
const UI = "Screen state on this device only; nothing is saved to the lifter's data.";

/** Every app action and its connector match. Keys are store actions, outbox writes, RPCs and edge functions. */
const PARITY: Record<string, Match> = {
  // Store: profile and settings
  setProfile: { actions: ["update_settings"] },
  updateProfile: { actions: ["update_settings"] },
  updateDietPhase: { actions: ["update_settings"] },
  updateWeightUnit: { actions: ["update_settings"] },
  updateAutoProgression: { actions: ["update_settings"] },
  updateProfileNotes: { actions: ["update_settings"] },
  updateGoals: { actions: ["update_settings"] },
  updateVolumeLandmarks: { actions: ["update_settings"] },
  resetToDefaults: { actions: ["update_settings"] },
  updateRecoveryAdjusts: { excluded: ADR4 },
  updateComparisonProfile: { excluded: "Bodyweight, sex and birth year are used only for the in-app lift comparison; the connector never reads or writes them." },
  // Store: plans
  createMesocycle: { actions: ["create_mesocycle", "set_mesocycle_active"] },
  addMesocycle: { actions: ["create_mesocycle", "duplicate_plan"] },
  updateMesocycle: { actions: ["edit_week", "rename_plan", "skip_week", "set_mesocycle_active"] },
  deleteMesocycle: { actions: ["delete_plan"] },
  endMesocycle: { actions: ["end_plan"] },
  getActiveMesocycle: { tools: ["get_today", "list_mesocycles"] },
  restoreBackup: { excluded: "Replacing all data from a backup file is a lifter-only action in Settings; the connector exports with export_data and changes data one previewed change at a time." },
  // Store: workouts
  startWorkout: { actions: ["start_workout"] },
  requestStart: { excluded: UI },
  clearPendingStart: { excluded: UI },
  viewCompletedWorkout: { tools: ["get_workout_history"] },
  completeWorkout: { actions: ["finish_workout"] },
  setRecordNoteFlags: { excluded: "Pain flags come from the app's note check on the lifter's own note; the connector writes notes (set_workout_note) but never flags." },
  updateWorkoutExercise: { actions: ["edit_active_workout"] },
  updateWorkoutSet: { actions: ["log_set"] },
  updateWorkoutSets: { actions: ["log_set"] },
  setRepsInReserve: { actions: ["set_exercise_feedback", "log_set"] },
  setStimulus: { actions: ["set_exercise_feedback"] },
  cancelWorkout: { actions: ["cancel_workout"] },
  addSetToActiveExercise: { actions: ["edit_active_workout"] },
  removeSetFromActiveExercise: { actions: ["edit_active_workout"] },
  skipActiveExercise: { actions: ["edit_active_workout"] },
  removeActiveExercise: { actions: ["edit_active_workout"] },
  reorderActiveExercise: { actions: ["edit_active_workout"] },
  updateExerciseFeedback: { actions: ["set_exercise_feedback"] },
  updateWorkoutFeedback: { actions: ["set_workout_feedback"] },
  // Store: library
  setExercises: { excluded: "Loads the built-in exercise catalog into the app; the connector reads it with search_exercises." },
  addCustomExercise: { actions: ["save_custom_exercise"] },
  deleteCustomSplit: { actions: ["remove_custom_split"] },
  toggleFavoriteExercise: { actions: ["set_favorite"] },
  // Store: progress, onboarding and device state
  markProgressSeen: { excluded: "Celebrations claimed, lessons read and tags opened happen as the lifter sees them in the app; the connector reads them with get_progress and get_learning." },
  logDay: { excluded: "Days off are the lifter's own log, made on Home; the connector reads them (get_progress, get_workout_history) and never writes one." },
  setWorkoutDay: { excluded: "Training days are set by the lifter in the plan; the connector reads them through get_progress and never moves a Workout's day." },
  saveRestCheckin: { actions: ["log_rest_checkin"], tools: ["get_recovery"] },
  setTrainerTips: { excluded: "Whether Ember shows tips in the app is a display choice on the lifter's screen; the connector shows no tips." },
  setOnboardingComplete: { excluded: "Onboarding is the app's first-run flow; the connector reads its status with get_preferences." },
  setRecovery: { excluded: ADR4 },
  setOwner: { excluded: "Which account owns this device's cache is set by signing in, never by an AI." },
  clearUserData: { excluded: "Clears this device's cache on sign-out or Delete my data, which only the lifter can do in the app." },
  // Outbox writes (ADR 0001: the app's only cloud write path)
  mesocycleUpsert: { actions: ["create_mesocycle", "edit_week", "skip_week", "duplicate_plan", "end_plan", "rename_plan", "decide_review_suggestion"] },
  mesocycleDelete: { actions: ["delete_plan"] },
  profileUpsert: { actions: ["update_settings"] },
  preferencesUpsert: { actions: ["set_favorite", "save_custom_exercise", "remove_custom_exercise", "save_custom_split", "remove_custom_split"] },
  historyUpsert: { actions: ["finish_workout", "set_workout_note"] },
  activeWorkoutUpsert: { actions: ["start_workout", "log_set", "edit_active_workout", "set_workout_feedback", "set_exercise_feedback", "cancel_workout"] },
  planShareUpsert: { actions: ["create_share_link"] },
  restCheckinUpsert: { actions: ["log_rest_checkin"], tools: ["get_recovery"] },
  weeklyReviewDecisions: { actions: ["decide_review_suggestion"], tools: ["get_weekly_reviews"] },
  // Database calls
  agent_list_keys: { excluded: "Connected apps are listed and managed by the lifter in Settings; an AI cannot see or change its own access." },
  agent_grant_oauth: { excluded: "Granting access happens on the consent screen, never from an AI." },
  agent_revoke_key: { excluded: "Revoking access is the lifter's control in Settings, never an AI's." },
  agent_epoch: { excluded: "The app's check for changes made by an AI; the connector has its own revision on every read." },
  app_read_state: { tools: ["export_data", "get_profile", "list_mesocycles", "get_preferences"] },
  get_plan_share: { tools: ["list_share_links", "export_plan"] },
  delete_my_data: { excluded: "ADR 0003: Delete my data runs online and only from the lifter's own Settings, never from an AI." },
  // Edge functions
  "myoquant-wearables": { excluded: ADR4 },
  "myoquant-weekly-review": { excluded: "Ember writes the weekly review in the app with the app's AI; the connector reads it with get_weekly_reviews." },
  "myoquant-note-check": { excluded: "The pain check of a note runs in the app; notes written through the connector are never checked or flagged." },
  "myoquant-wake": { excluded: "Wake Me Up is the lifter's own honor system: only the lifter takes the morning photo, sets the stake or marks it paid, never an AI." },
};

const source = (path: string) => readFile(new URL(`../${path}`, import.meta.url), "utf8");
async function sourceFiles(dir: string): Promise<string[]> {
  const { readdir } = await import("node:fs/promises");
  const entries = await readdir(new URL(`../${dir}`, import.meta.url), { recursive: true, withFileTypes: true });
  return entries.filter(e => e.isFile() && /\.tsx?$/.test(e.name)).map(e => `${e.parentPath.slice(e.parentPath.indexOf(dir))}/${e.name}`);
}

/** Every action the app can take: store actions, outbox writes, database calls and edge function calls. */
async function appActions(): Promise<string[]> {
  const store = await source("src/lib/store.ts");
  const state = store.slice(store.indexOf("export interface AppState {"), store.indexOf("\n}\n", store.indexOf("export interface AppState {")));
  const storeActions = [...state.matchAll(/^ {2}(\w+): \(/gm)].map(m => m[1]);
  const outbox = [...(await source("src/lib/cloud-rows.ts")).matchAll(/^export const (\w+) = \([^)]*\): OutboxInput/gm)].map(m => m[1]);
  const calls: string[] = [];
  for (const file of (await sourceFiles("src")).filter(f => !f.startsWith("src/lib/agents/"))) {
    const text = await source(file);
    calls.push(...[...text.matchAll(/\.rpc\("(\w+)"/g)].map(m => m[1]), ...[...text.matchAll(/functions\/v1\/([\w-]+)/g)].map(m => m[1]));
  }
  assert.ok(storeActions.length > 30 && outbox.length > 5, "the app's actions were found");
  return [...new Set([...storeActions, ...outbox, ...calls])].sort();
}
/** App actions with neither a connector match nor a reason. */
const unmatched = (actions: string[]) => actions.filter(a => !(a in PARITY));

test("every action the app can take has a connector action or tool, or a stated reason it is left out", async () => {
  const missing = unmatched(await appActions());
  assert.deepEqual(missing, [], `App actions with no connector match: ${missing.join(", ")}. Add a connector action (schema.ts, domain.ts) or an exclusion with its reason to PARITY.`);
});

test("the guard fails when the app gains an action the connector does not have", async () => {
  assert.deepEqual(unmatched([...await appActions(), "addSupersetToWorkout"]), ["addSupersetToWorkout"]);
});

test("the parity list names only real app actions and real connector actions and tools", async () => {
  const actions = new Set(await appActions());
  const connectorActions = new Set<string>(operationSchema.options.map(o => o.shape.action.value));
  for (const [appAction, match] of Object.entries(PARITY)) {
    assert.ok(actions.has(appAction), `${appAction} is no longer an app action; remove it from PARITY`);
    if ("excluded" in match) { assert.ok(match.excluded.trim().length > 20, `${appAction} needs a reason`); continue; }
    assert.ok((match.actions?.length ?? 0) + (match.tools?.length ?? 0) > 0, appAction);
    for (const a of match.actions ?? []) assert.ok(connectorActions.has(a), `${appAction}: no connector action ${a}`);
    for (const t of match.tools ?? []) assert.ok((TOOLS as readonly string[]).includes(t), `${appAction}: no connector tool ${t}`);
  }
});

test("recovery and wearable actions are intentional exclusions (ADR 0004)", () => {
  for (const name of ["updateRecoveryAdjusts", "setRecovery", "myoquant-wearables"]) {
    const match = PARITY[name];
    assert.ok("excluded" in match && /ADR 0004/.test(match.excluded), name);
  }
});
