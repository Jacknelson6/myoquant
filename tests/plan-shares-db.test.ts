import assert from "node:assert/strict";
import { before, beforeEach, test } from "node:test";
import type { PGlite } from "@electric-sql/pglite";
import { asActor, openDatabase, owner, resetDatabase, USER_A, USER_B } from "./db-helper.ts";

let db: PGlite;
before(async () => { db = await openDatabase(); });
beforeEach(async () => { await resetDatabase(db); });

const snapshot = JSON.stringify({ v: 1, name: "Block", split: "PPL", weeks: 5, workouts: [], volume: [] });
const read = (slug: string, actor = { role: "anon" as const }) =>
  asActor(db, actor, async tx => (await tx.query<{ r: { snapshot: { name: string } } | null }>("select public.get_plan_share($1) as r", [slug])).rows[0].r);

test("an owner shares a plan and anyone reads it by slug, without the owner", async () => {
  await asActor(db, owner(USER_A), tx => tx.query("insert into public.plan_shares(slug, mesocycle_id, snapshot) values ($1, 'meso-a', $2)", ["AbCdEf123456", snapshot]));
  const shared = await read("AbCdEf123456");
  assert.equal(shared?.snapshot.name, "Block");
  assert.equal(JSON.stringify(shared).includes(USER_A), false);
  assert.equal(await read("nopenopenope"), null);
});

test("only the owner sees or revokes the row; a revoked link reads as gone", async () => {
  await asActor(db, owner(USER_A), tx => tx.query("insert into public.plan_shares(slug, snapshot) values ($1, $2)", ["Slug00000001", snapshot]));
  const seenByB = await asActor(db, owner(USER_B), async tx => (await tx.query("select slug from public.plan_shares")).rows.length);
  assert.equal(seenByB, 0);
  await assert.rejects(asActor(db, { role: "anon" }, tx => tx.query("select slug from public.plan_shares")));
  await assert.rejects(asActor(db, owner(USER_B), tx => tx.query("insert into public.plan_shares(slug, user_id, snapshot) values ($1, $2, $3)", ["Slug00000002", USER_A, snapshot])));
  await asActor(db, owner(USER_A), tx => tx.query("update public.plan_shares set revoked_at = now() where slug = 'Slug00000001'"));
  assert.equal(await read("Slug00000001"), null);
});
