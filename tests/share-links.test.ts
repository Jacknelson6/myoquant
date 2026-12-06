// Share links and markdown export from the AI (#71): the connector makes, lists and revokes the same plan_shares rows
// the app's Share plan makes, with the same frozen snapshot (src/lib/plan-export.ts), and export_plan returns the
// app's Copy as markdown text.
import assert from "node:assert/strict";
import { before, beforeEach, describe, test } from "node:test";
import type { PGlite } from "@electric-sql/pglite";
import { prepareChange } from "../src/lib/agents/domain.ts";
import { AgentError, type Snapshot } from "../src/lib/agents/types.ts";
import { getExerciseById } from "../src/lib/exercises.ts";
import { parsePlanSnapshot, planSnapshot } from "../src/lib/plan-export.ts";
import { applyPreview, asActor, createKey, openDatabase, owner, previewOperation, previewPatch, readState, resetDatabase, rpc, service, USER_B } from "./db-helper.ts";
import { fixtureCustomExercise, fixtureSnapshot, NOW } from "./fixtures.ts";

/** The lookup the app's plan menu uses (src/components/plan-actions.tsx). */
const appLookup = (state: Snapshot) => (id: string) => getExerciseById(id) ?? state.preferences.customExercises.find(c => c.id === id);

function refuses(state: Snapshot, operation: unknown, code: string): void {
  assert.throws(() => prepareChange(state, operation, NOW), (error: unknown) => {
    assert.ok(error instanceof AgentError);
    assert.equal(error.code, code);
    assert.match(error.message, /^[A-Z].*\.$/, "a plain sentence");
    return true;
  });
}

test("create_share_link stores the app's frozen snapshot of the plan under a new slug, and says where the link is", () => {
  const state = fixtureSnapshot();
  const custom = fixtureCustomExercise();
  state.preferences.customExercises.push(custom);
  state.mesocycles[0].workouts[0].exercises.push({ exerciseId: custom.id, targetSets: 3, targetReps: 12, repRange: { min: 10, max: 15 }, sets: [] });
  const change = prepareChange(state, { action: "create_share_link", mesocycleId: "meso-a" }, NOW);
  assert.equal(change.scope, "plans:write");
  assert.equal(change.undoable, true);
  const [share] = change.patch.shares!;
  assert.match(share.slug, /^[A-Za-z0-9]{12}$/);
  assert.equal(share.mesocycleId, "meso-a");
  assert.deepEqual(share.snapshot, planSnapshot(state.mesocycles[0], appLookup(state)));
  assert.equal(share.snapshot.workouts[0].exercises[1].name, custom.name);
  assert.deepEqual(change.inverse.revokeShares, [share.slug], "undo takes the link down");
  assert.ok(change.summary.includes(`https://myoquant.com/p?s=${share.slug}`));
  assert.ok(prepareChange(state, { action: "create_share_link", mesocycleId: "meso-a" }, NOW, undefined, { shareOrigin: "https://staging.example" }).summary.includes("https://staging.example/p?s="));
  refuses(state, { action: "create_share_link", mesocycleId: "nope" }, "invalid_change");
});

const withShares = (): Snapshot => ({ ...fixtureSnapshot(), shares: [
  { slug: "LiveLink0001", mesocycleId: "meso-a", createdAt: NOW - 1000, revokedAt: null },
  { slug: "GoneLink0001", mesocycleId: "meso-a", createdAt: NOW - 2000, revokedAt: NOW - 500 },
] });

test("create_share_link warns when the plan already has live links", () => {
  assert.deepEqual(prepareChange(fixtureSnapshot(), { action: "create_share_link", mesocycleId: "meso-a" }, NOW).warnings, []);
  assert.match(prepareChange(withShares(), { action: "create_share_link", mesocycleId: "meso-a" }, NOW).warnings.join(" "), /already has 1 live link/);
});

test("revoke_share_link takes a live link down for good; unknown or already revoked links are refused", () => {
  const change = prepareChange(withShares(), { action: "revoke_share_link", slug: "LiveLink0001" }, NOW);
  assert.equal(change.scope, "plans:write");
  assert.deepEqual(change.patch.revokeShares, ["LiveLink0001"]);
  assert.equal(change.undoable, true, "undo brings the same link back");
  assert.deepEqual(change.inverse.restoreShares, ["LiveLink0001"]);
  assert.match(change.summary, /LiveLink0001/);
  refuses(withShares(), { action: "revoke_share_link", slug: "GoneLink0001" }, "share_revoked");
  refuses(withShares(), { action: "revoke_share_link", slug: "SomeoneElse1" }, "share_not_found");
  refuses(fixtureSnapshot(), { action: "revoke_share_link", slug: "LiveLink0001" }, "share_not_found");
});

// The connector's writes on the real schema (PGlite, every migration): the link it makes is the app's kind of row.
describe("share links on the database", () => {
  let db: PGlite;
  before(async () => { db = await openDatabase(); });
  beforeEach(async () => { await resetDatabase(db); });
  const publicRead = (slug: string) => asActor(db, { role: "anon" }, async tx =>
    (await tx.query<{ r: { snapshot: unknown } | null }>("select public.get_plan_share($1) as r", [slug])).rows[0].r);

  test("a link made by the connector opens on the public share page; undo and revoke make it gone", async () => {
    const key = await createKey(db);
    const before = await readState(db, key.hash);
    const preview = await previewOperation(db, key.hash, { action: "create_share_link", mesocycleId: "meso-a" });
    const applied = await applyPreview(db, key.hash, preview);
    const [share] = preview.patch.shares!;
    assert.ok(applied.revision > before.revision, "a share write moves the revision, so stale previews and undo see it");
    assert.deepEqual(parsePlanSnapshot((await publicRead(share.slug))?.snapshot), share.snapshot);
    const state = await readState(db, key.hash);
    assert.deepEqual(state.shares!.map(s => [s.slug, s.mesocycleId, s.revokedAt]), [[share.slug, "meso-a", null]]);
    assert.equal(typeof state.shares![0].createdAt, "number");

    const undo = await rpc<{ id: string }>(db, service, "agent_undo_preview", [key.hash, applied.auditId]);
    await applyPreview(db, key.hash, undo, "request-undo-1");
    assert.equal(await publicRead(share.slug), null, "undo takes the link down");

    const second = await previewOperation(db, key.hash, { action: "create_share_link", mesocycleId: "meso-a" });
    await applyPreview(db, key.hash, second, "request-0002");
    const slug = second.patch.shares![0].slug;
    assert.ok(await publicRead(slug));
    await applyPreview(db, key.hash, await previewOperation(db, key.hash, { action: "revoke_share_link", slug }), "request-0003");
    assert.equal(await publicRead(slug), null, "a revoked link reads as gone");
    assert.notEqual((await readState(db, key.hash)).shares!.find(s => s.slug === slug)!.revokedAt, null);
  });

  test("listing never shows another user's links, and their links cannot be overwritten or revoked", async () => {
    const snapshot = JSON.stringify({ v: 1, name: "B's block", split: "PPL", weeks: 4, workouts: [], volume: [] });
    await asActor(db, owner(USER_B), tx => tx.query("insert into public.plan_shares(slug, mesocycle_id, snapshot) values ('BlairLink001', 'meso-b', $1)", [snapshot]));
    const key = await createKey(db);
    assert.deepEqual((await readState(db, key.hash)).shares, []);
    const stolen = { slug: "BlairLink001", mesocycleId: "meso-a", snapshot: JSON.parse(snapshot) };
    await assert.rejects(applyPreview(db, key.hash, await previewPatch(db, key.hash, { shares: [stolen] })), /ownership_conflict/);
    await assert.rejects(applyPreview(db, key.hash, await previewPatch(db, key.hash, { revokeShares: ["BlairLink001"] }), "request-0002"), /ownership_conflict/);
    await assert.rejects(applyPreview(db, key.hash, await previewPatch(db, key.hash, { shares: [{ ...stolen, slug: "AlexLink0001", mesocycleId: "meso-b" }] }), "request-0003"), /ownership_conflict/, "only the caller's own plans");
    assert.ok(await publicRead("BlairLink001"), "Blair's link is untouched");
  });

  // The app's own share writes (outbox planShare.upsert, Revoke in the share sheet) move the revision like any app write.
  const appRevoke = async (hash: string, slug: string) => {
    const { epoch } = await readState(db, hash);
    await asActor(db, owner(undefined, String(epoch)), tx => tx.query("update public.plan_shares set revoked_at = now() where slug = $1", [slug]));
  };
  const appShare = async (hash: string, slug: string) => {
    const { epoch } = await readState(db, hash);
    const snapshot = JSON.stringify({ v: 1, name: "Alex block", split: "PPL", weeks: 4, workouts: [], volume: [] });
    await asActor(db, owner(undefined, String(epoch)), tx => tx.query("insert into public.plan_shares(slug, mesocycle_id, snapshot) values ($1, 'meso-a', $2)", [slug, snapshot]));
  };

  test("the app's share writes move the revision, so a preview made before them is a revision conflict", async () => {
    const key = await createKey(db);
    const start = (await readState(db, key.hash)).revision;
    await appShare(key.hash, "AppLink00001");
    assert.ok((await readState(db, key.hash)).revision > start, "an app share moves the revision");
    const preview = await previewOperation(db, key.hash, { action: "revoke_share_link", slug: "AppLink00001" });
    await appRevoke(key.hash, "AppLink00001");
    await assert.rejects(applyPreview(db, key.hash, preview), /revision_conflict/);
  });

  test("undo of a connector link the app revoked since is refused as newer data, never as someone else's record", async () => {
    const key = await createKey(db);
    const preview = await previewOperation(db, key.hash, { action: "create_share_link", mesocycleId: "meso-a" });
    const applied = await applyPreview(db, key.hash, preview);
    const slug = preview.patch.shares![0].slug;
    // Undo prepared first, then the app revokes: applying the undo is a revision conflict.
    const undo = await rpc<{ id: string }>(db, service, "agent_undo_preview", [key.hash, applied.auditId]);
    await appRevoke(key.hash, slug);
    await assert.rejects(applyPreview(db, key.hash, undo, "request-undo-1"), /revision_conflict/);
    // Undo asked for after the app's revoke: newer data was written.
    await assert.rejects(rpc(db, service, "agent_undo_preview", [key.hash, applied.auditId]), /undo_conflict/);
  });

  test("revoking a link that is already revoked is refused as share_revoked", async () => {
    const key = await createKey(db);
    await appShare(key.hash, "AppLink00002");
    await appRevoke(key.hash, "AppLink00002");
    await assert.rejects(applyPreview(db, key.hash, await previewPatch(db, key.hash, { revokeShares: ["AppLink00002"] })), /share_revoked/);
  });

  test("the share helper is internal: no API role can call it", async () => {
    for (const role of ["anon", "authenticated", "service_role"]) {
      assert.equal((await db.query<{ a: boolean }>("select has_function_privilege($1, 'public.agent_apply_shares(uuid, jsonb)', 'EXECUTE') as a", [role])).rows[0].a, false, role);
    }
  });
});

describe("undoing a revoke", () => {
  let db: PGlite;
  before(async () => { db = await openDatabase(); });
  beforeEach(async () => { await resetDatabase(db); });
  const publicRead = (slug: string) => asActor(db, { role: "anon" }, async tx =>
    (await tx.query<{ r: { snapshot: unknown } | null }>("select public.get_plan_share($1) as r", [slug])).rows[0].r);

  test("revoke_share_link is undoable: undo brings the same link and snapshot back", async () => {
    const key = await createKey(db);
    const made = await previewOperation(db, key.hash, { action: "create_share_link", mesocycleId: "meso-a" });
    await applyPreview(db, key.hash, made);
    const slug = made.patch.shares![0].slug;
    const revoke = await previewOperation(db, key.hash, { action: "revoke_share_link", slug });
    assert.equal(revoke.undoable, true);
    assert.deepEqual(revoke.inverse.restoreShares, [slug]);
    const applied = await applyPreview(db, key.hash, revoke, "request-0002");
    assert.equal(await publicRead(slug), null);
    const undo = await rpc<{ id: string }>(db, service, "agent_undo_preview", [key.hash, applied.auditId]);
    await applyPreview(db, key.hash, undo, "request-undo-1");
    assert.deepEqual(parsePlanSnapshot((await publicRead(slug))?.snapshot), made.patch.shares![0].snapshot);
    assert.equal((await readState(db, key.hash)).shares!.find(s => s.slug === slug)!.revokedAt, null);
  });

  test("another user's link cannot be restored", async () => {
    const snapshot = JSON.stringify({ v: 1, name: "B's block", split: "PPL", weeks: 4, workouts: [], volume: [] });
    await asActor(db, owner(USER_B), tx => tx.query("insert into public.plan_shares(slug, mesocycle_id, snapshot, revoked_at) values ('BlairLink002', 'meso-b', $1, now())", [snapshot]));
    const key = await createKey(db);
    await assert.rejects(applyPreview(db, key.hash, await previewPatch(db, key.hash, { restoreShares: ["BlairLink002"] })), /ownership_conflict/);
    assert.equal(await publicRead("BlairLink002"), null);
  });
});
