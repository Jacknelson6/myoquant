import assert from "node:assert/strict";
import test from "node:test";
import {
  aiConnection, appLinkFor, isGrantActive, mesocycleHandoffPrompt, PRIORITIES_PLACEHOLDER, type AgentGrantRow,
} from "../src/lib/agents/handoff.ts";

const NOW = Date.parse("2026-12-06T12:00:00Z");
const grant = (over: Partial<AgentGrantRow> = {}): AgentGrantRow => ({
  name: "Claude",
  scopes: ["data:read", "plans:write"],
  expiresAt: "2027-01-01T00:00:00Z",
  revokedAt: null,
  oauthClientId: "client-1",
  oauthClientName: "Claude",
  ...over,
});

test("a grant is active until it is revoked or expires", () => {
  assert.equal(isGrantActive(grant(), NOW), true);
  assert.equal(isGrantActive(grant({ revokedAt: "2026-12-01T00:00:00Z" }), NOW), false);
  assert.equal(isGrantActive(grant({ expiresAt: "2026-12-06T12:00:00Z" }), NOW), false);
});

test("only OAuth app grants count as a connected AI", () => {
  assert.deepEqual(aiConnection([], NOW), { connected: false, apps: [], canWritePlans: false });
  assert.deepEqual(aiConnection([grant({ oauthClientId: null })], NOW), { connected: false, apps: [], canWritePlans: false });
  assert.deepEqual(aiConnection([grant({ revokedAt: "2026-12-01T00:00:00Z" })], NOW).connected, false);
});

test("connected apps are named once and plan access is reported", () => {
  const status = aiConnection(
    [
      grant(),
      grant({ oauthClientId: "client-2", oauthClientName: "Claude" }),
      grant({ oauthClientId: "client-3", oauthClientName: null, name: "ChatGPT", scopes: ["data:read"] }),
    ],
    NOW,
  );
  assert.equal(status.connected, true);
  assert.deepEqual(status.apps, ["Claude", "ChatGPT"]);
  assert.equal(status.canWritePlans, true);
  assert.equal(aiConnection([grant({ scopes: ["data:read"] })], NOW).canWritePlans, false);
});

test("the open link follows the connected app", () => {
  assert.equal(appLinkFor("Claude")?.label, "Open Claude");
  assert.equal(appLinkFor("ChatGPT")?.label, "Open ChatGPT");
  assert.equal(appLinkFor("OpenAI ChatGPT")?.label, "Open ChatGPT");
  assert.equal(appLinkFor("Cursor"), null);
});

test("the handoff prompt carries the profile basics and the real tool names", () => {
  const prompt = mesocycleHandoffPrompt({ availableDays: 4, trainingAge: "intermediate", goal: "hypertrophy", weightUnit: "kg" });
  assert.match(prompt, /4 days a week/);
  assert.match(prompt, /intermediate/);
  assert.match(prompt, /my goal is to build muscle/);
  assert.match(prompt, /\bkg\b/);
  assert.ok(prompt.includes(PRIORITIES_PLACEHOLDER));
  for (const tool of ["get_profile", "list_mesocycles", "list_splits", "search_exercises", "preview_change", "create_mesocycle", "apply_change"]) {
    assert.ok(prompt.includes(tool), `mentions ${tool}`);
  }
  assert.ok(!prompt.includes("\u2014"), "no em dashes");
});

test("the handoff prompt reads naturally for one day and without a profile", () => {
  assert.match(mesocycleHandoffPrompt({ availableDays: 1, trainingAge: "beginner", goal: "strength", weightUnit: "lbs" }), /1 day a week/);
  const bare = mesocycleHandoffPrompt(null);
  assert.ok(bare.includes(PRIORITIES_PLACEHOLDER));
  assert.ok(!/undefined|null/.test(bare));
});
