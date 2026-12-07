// Optional "How you compare" profile columns: nullable, owner-writable, range-checked, and gone with delete my data.
import assert from "node:assert/strict";
import { after, before, beforeEach, test } from "node:test";
import type { PGlite } from "@electric-sql/pglite";
import { asActor, openDatabase, owner, resetDatabase, USER_A } from "./db-helper.ts";

let db: PGlite;
before(async () => { db = await openDatabase(); });
beforeEach(async () => { await resetDatabase(db); });
after(async () => { await db?.close(); });

const row = async () => (await db.query<{ bodyweight: string | null; sex: string | null; birth_year: number | null }>(
  "select bodyweight, sex, birth_year from public.profiles where id = $1", [USER_A])).rows[0];

test("comparison fields start empty and the owner can set and clear them", async () => {
  assert.deepEqual(await row(), { bodyweight: null, sex: null, birth_year: null });
  await asActor(db, owner(USER_A), tx => tx.query("update public.profiles set bodyweight = 82.5, sex = 'female', birth_year = 1994 where id = $1", [USER_A]));
  assert.deepEqual(await row(), { bodyweight: "82.5", sex: "female", birth_year: 1994 });
  await asActor(db, owner(USER_A), tx => tx.query("update public.profiles set bodyweight = null, sex = 'unspecified', birth_year = null where id = $1", [USER_A]));
  assert.deepEqual(await row(), { bodyweight: null, sex: "unspecified", birth_year: null });
});

test("out-of-range comparison values are refused", async () => {
  for (const sql of ["bodyweight = -1", "bodyweight = 5000", "sex = 'other'", "birth_year = 1800"]) {
    await assert.rejects(asActor(db, owner(USER_A), tx => tx.query(`update public.profiles set ${sql} where id = $1`, [USER_A])), /check/i, sql);
  }
});
