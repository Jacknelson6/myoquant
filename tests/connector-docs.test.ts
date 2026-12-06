// Connector docs (#74): the guide an agent reads (myoquant://guide) and docs/MCP.md describe every tool and every
// preview_change action with the permission it needs.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { createAgentServer, TOOLS } from "../src/lib/agents/server.ts";
import { actionScopes, scopes, type Scope } from "../src/lib/agents/schema.ts";
import type { AgentRepository } from "../src/lib/agents/types.ts";
import { fixtureSnapshot } from "./fixtures.ts";

async function guideFor(granted: Scope[]) {
  const repo = { snapshot: async () => fixtureSnapshot() } as unknown as AgentRepository;
  const server = createAgentServer(repo, { userId: "u", credentialId: "c", scopes: granted });
  const [a, b] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: "docs-test", version: "1.0.0" });
  await Promise.all([server.connect(a), client.connect(b)]);
  try {
    const tools = (await client.listTools()).tools.map(t => t.name);
    const contents = (await client.readResource({ uri: "myoquant://guide" })).contents[0];
    return { tools, text: String((contents as { text: string }).text) };
  } finally { await client.close(); }
}

test("the connector registers exactly the tools it documents", async () => {
  assert.deepEqual((await guideFor([...scopes])).tools.sort(), [...TOOLS].sort());
});

test("the guide describes every tool with its permission and every action with the permission it needs", async () => {
  const { text } = await guideFor([...scopes]);
  for (const tool of TOOLS) assert.match(text, new RegExp(`^- ${tool} \\([^)]+\\): \\S`, "m"), tool);
  for (const [action, scope] of Object.entries(actionScopes)) assert.match(text, new RegExp(`^- ${action} \\(${scope}`, "m"), action);
  const reader = await guideFor(["data:read"]);
  assert.match(reader.text, /^- skip_week \(plans:write, not granted to this connection\)/m, "a read-only grant learns what it would need");
  assert.doesNotMatch(reader.text, /^- preview_change /m, "and sees only its own tools");
});

test("docs/MCP.md lists every tool with its permission and every action under its permission", async () => {
  const doc = await readFile(new URL("../docs/MCP.md", import.meta.url), "utf8");
  const rows = doc.split("\n").filter(l => l.startsWith("| `"));
  for (const tool of TOOLS) {
    const row = rows.find(r => r.split("|")[1].includes(`\`${tool}\``));
    assert.ok(row, `docs/MCP.md has no tool row for ${tool}`);
    assert.ok(row.split("|").filter(Boolean).at(-1)!.trim().length > 0, `${tool} has no permission`);
  }
  for (const [action, scope] of Object.entries(actionScopes)) {
    const row = rows.find(r => r.startsWith(`| \`${scope}\``));
    assert.ok(row?.includes(`\`${action}\``), `docs/MCP.md lists ${action} under ${scope}`);
  }
});
