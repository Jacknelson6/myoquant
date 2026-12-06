import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import { createAgentServer } from "./server.ts";
import { protectedResourceMetadata } from "./oauth.ts";
import { AgentError, type AgentRepository } from "./types.ts";

const MAX_BODY = 1_000_000;
export function createMcpHandler(options: {
  verifyToken: (token: string) => Promise<{ userId: string; clientId: string }>;
  resolveGrant: (userId: string, clientId: string) => Promise<string | null>;
  repository: (tokenHash: string) => AgentRepository;
  now?: () => number; allowedOrigins: string[]; resource: string; issuer: string; resourceMetadataUrl: string;
}) {
  return async (request: Request): Promise<Response> => {
    if (request.method === "OPTIONS" && /\/\.well-known\/oauth-protected-resource(\/mcp)?\/?$/.test(new URL(request.url).pathname)) {
      return new Response(null, { status: 204, headers: { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Methods": "GET, OPTIONS", "Access-Control-Allow-Headers": "mcp-protocol-version, content-type" } });
    }
    if (request.method === "GET" && /\/\.well-known\/oauth-protected-resource(\/mcp)?\/?$/.test(new URL(request.url).pathname)) {
      return Response.json(protectedResourceMetadata(options.resource, options.issuer), { headers: { "Access-Control-Allow-Origin": "*", "Cache-Control": "public, max-age=300", "X-Content-Type-Options": "nosniff" } });
    }
    const origin = request.headers.get("origin");
    const headers = new Headers({ "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff", "Vary": "Origin" });
    const json = (body: unknown, status: number) => Response.json(body, { status, headers });
    if (origin && !options.allowedOrigins.includes(origin)) return json({ error: "origin_not_allowed" }, 403);
    if (origin) headers.set("Access-Control-Allow-Origin", origin);
    headers.set("Access-Control-Allow-Headers", "authorization, content-type, accept, mcp-protocol-version, mcp-session-id");
    headers.set("Access-Control-Allow-Methods", "POST, GET, OPTIONS");
    headers.set("Access-Control-Expose-Headers", "WWW-Authenticate, Retry-After");
    if (request.method === "OPTIONS") return new Response(null, { status: 204, headers });
    const challenge = (withError: boolean) => `Bearer resource_metadata="${options.resourceMetadataUrl}"${withError ? ', error="invalid_token"' : ""}`;
    const bearer = /^Bearer (\S+)$/i.exec(request.headers.get("authorization") ?? "")?.[1];
    if (!bearer) { headers.set("WWW-Authenticate", challenge(false)); return json({ error: "invalid_token", message: "Sign in to Myoquant to connect." }, 401); }
    let subject: { userId: string; clientId: string };
    try { subject = await options.verifyToken(bearer); }
    catch { headers.set("WWW-Authenticate", challenge(true)); return json({ error: "invalid_token", message: "Your Myoquant session expired. Reconnect the app." }, 401); }
    let server: ReturnType<typeof createAgentServer> | undefined;
    try {
      const tokenHash = await options.resolveGrant(subject.userId, subject.clientId);
      if (!tokenHash) { headers.set("WWW-Authenticate", challenge(true)); return json({ error: "invalid_token", message: "This app is not connected to Myoquant, or access was revoked." }, 401); }
      const repo = options.repository(tokenHash);
      const identity = await repo.authenticate();
      if (request.method !== "POST") { headers.set("Allow", "POST, OPTIONS"); return json({ error: "method_not_allowed" }, 405); }
      if (!request.headers.get("content-type")?.toLowerCase().includes("application/json")) return json({ error: "application_json_required" }, 415);
      if (Number(request.headers.get("content-length")) > MAX_BODY) return json({ error: "request_too_large" }, 413);
      const reader = request.body?.getReader();
      if (!reader) return json({ error: "empty_request" }, 400);
      const chunks: Uint8Array[] = []; let length = 0;
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        length += value.length;
        if (length > MAX_BODY) { await reader.cancel(); return json({ error: "request_too_large" }, 413); }
        chunks.push(value);
      }
      const body = new Uint8Array(length); let offset = 0;
      for (const chunk of chunks) { body.set(chunk, offset); offset += chunk.length; }
      let parsedBody: unknown;
      try { parsedBody = JSON.parse(new TextDecoder().decode(body)); } catch { return json({ error: "invalid_json" }, 400); }
      const transport = new WebStandardStreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
      server = createAgentServer(repo, identity, options.now);
      await server.connect(transport);
      const response = await transport.handleRequest(request, { parsedBody });
      // Consume the JSON response before closing transport; no live SSE/session state.
      const result = await response.arrayBuffer();
      const outgoing = new Headers(response.headers);
      headers.forEach((value, key) => outgoing.set(key, value));
      return new Response(response.status === 202 || response.status === 204 ? null : result, { status: response.status, headers: outgoing });
    } catch (error) {
      const code = error instanceof AgentError ? error.code : "backend_error";
      const status = code === "invalid_token" ? 401 : code === "rate_limit_exceeded" ? 429 : 503;
      if (status === 401) headers.set("WWW-Authenticate", challenge(true));
      if (status === 429) headers.set("Retry-After", "60");
      return json({ error: code, message: error instanceof AgentError ? error.message : "Myoquant is temporarily unavailable." }, status);
    } finally { await server?.close(); }
  };
}
