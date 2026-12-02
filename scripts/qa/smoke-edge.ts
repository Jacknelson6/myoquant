import assert from "node:assert/strict";
import { createMcpHandler } from "../../src/lib/agents/http.ts";
import type { AgentRepository } from "../../src/lib/agents/types.ts";
import { fixtureSnapshot } from "../../tests/fixtures.ts";

const repo: AgentRepository = {
  authenticate: async () => ({ userId: "fixture", credentialId: "fixture", scopes: ["data:read"] }),
  snapshot: async () => fixtureSnapshot(), audit: async () => [],
  preview: async () => { throw new Error("Read only"); },
  apply: async () => { throw new Error("Read only"); },
  undoPreview: async () => { throw new Error("Read only"); },
};
const token = "header.payload.signature";
const handler = createMcpHandler({
  verifyToken: async () => ({ userId: "fixture", clientId: "fixture-client" }), resolveGrant: async () => "fixture-grant-hash",
  resource: "https://fixture.example/mcp", issuer: "https://fixture.supabase.co/auth/v1", resourceMetadataUrl: "https://fixture.example/.well-known/oauth-protected-resource",
  repository: () => repo, allowedOrigins: [],
});
async function call(id: number, method: string, params: Record<string, unknown>) {
  const result = await handler(new Request("https://fixture.supabase.co/functions/v1/myoquant-mcp", {
    method: "POST", headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json", Accept: "application/json, text/event-stream", "MCP-Protocol-Version": "2025-11-25" },
    body: JSON.stringify({ jsonrpc: "2.0", id, method, params }),
  }));
  assert.equal(result.status, 200); return result.json();
}
const initialized = await call(1, "initialize", { protocolVersion: "2025-11-25", capabilities: {}, clientInfo: { name: "deno-smoke", version: "1.0.0" } });
assert.equal(initialized.result.serverInfo.name, "myoquant");
const discovery = await call(2, "tools/list", {});
assert.ok(discovery.result.tools.some((t: { name: string }) => t.name === "get_profile"));
assert.ok(!discovery.result.tools.some((t: { name: string }) => t.name === "apply_change"));
const profile = await call(3, "tools/call", { name: "get_profile", arguments: {} });
assert.equal(profile.result.structuredContent.data.profile.name, "Lifter");
console.log("Deno runtime: initialize, scoped tool discovery and profile read passed.");
