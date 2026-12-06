import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import { createAgentServer, TOOLS } from "./server.ts";
import { operationSchema } from "./schema.ts";
import { protectedResourceMetadata } from "./oauth.ts";
import { AgentError, type AgentRepository, type Identity } from "./types.ts";
import { sharedResultCache, type ResultCache } from "./cache.ts";

const MAX_BODY = 1_000_000;
/**
 * One line per connector call, for monitoring (#74). Only names from fixed lists, the HTTP status, an outcome code and
 * the duration: never arguments, results, identifiers or training data. tool and action are null or "unknown" when the
 * request named none or one the connector does not have.
 */
export interface CallLog { method: string | null; tool: string | null; action?: string; status: number; outcome: string; ms: number }
const METHODS = new Set(["initialize", "notifications/initialized", "ping", "tools/list", "tools/call", "resources/list", "resources/read", "resources/templates/list", "prompts/list", "prompts/get"]);
const ACTIONS = new Set<string>(operationSchema.options.map(o => o.shape.action.value));
const TOOL_NAMES = new Set<string>(TOOLS);
const CODE = /^[a-z_]{1,64}$/;
/** The JSON-RPC method, tool and preview action of a request, each only when it is one the connector knows. */
function callOf(body: unknown): Pick<CallLog, "method" | "tool" | "action"> {
  const message = (body && typeof body === "object" && !Array.isArray(body) ? body : {}) as { method?: unknown; params?: { name?: unknown; arguments?: { change?: { action?: unknown } } } };
  const method = typeof message.method === "string" ? (METHODS.has(message.method) ? message.method : "unknown") : null;
  if (method !== "tools/call") return { method, tool: null };
  const name = message.params?.name, tool = typeof name === "string" && TOOL_NAMES.has(name) ? name : "unknown";
  const action = tool === "preview_change" ? message.params?.arguments?.change?.action : undefined;
  return { method, tool, ...(typeof action === "string" ? { action: ACTIONS.has(action) ? action : "unknown" } : {}) };
}
/** "ok", a tool's refusal code, "tool_error" for SDK tool errors (unknown tool, bad input) or "rpc_error". */
function outcomeOf(status: number, body: ArrayBuffer): string {
  if (status >= 400) return `http_${status}`;
  if (!body.byteLength) return "ok";
  try {
    const message = JSON.parse(new TextDecoder().decode(body)) as { error?: unknown; result?: { isError?: boolean; content?: { text?: string }[] } };
    if (message.error) return "rpc_error";
    if (!message.result?.isError) return "ok";
    try {
      const code = (JSON.parse(message.result.content?.[0]?.text ?? "") as { error?: { code?: unknown } }).error?.code;
      return typeof code === "string" && CODE.test(code) ? code : "tool_error";
    } catch { return "tool_error"; }
  } catch { return "ok"; }
}

export function createMcpHandler(options: {
  verifyToken: (token: string) => Promise<{ userId: string; clientId: string }>;
  /** Grant lookup plus identity and state key in one call (agent_authorize). Preferred over resolveGrant. */
  authorize?: (userId: string, clientId: string) => Promise<{ tokenHash: string; identity: Identity } | null>;
  /** Older two-call path: the grant's hash, then repository.authenticate. */
  resolveGrant?: (userId: string, clientId: string) => Promise<string | null>;
  repository: (tokenHash: string) => AgentRepository;
  cache?: ResultCache;
  now?: () => number; allowedOrigins: string[]; resource: string; issuer: string; resourceMetadataUrl: string;
  /** Receives one line per call (the edge function prints it). */
  log?: (line: CallLog) => void;
}) {
  return async (request: Request): Promise<Response> => {
    const started = Date.now();
    const call: Pick<CallLog, "method" | "tool" | "action"> & { outcome?: string } = { method: null, tool: null };
    const response = await handle(request, call);
    if (call.outcome !== undefined) {
      options.log?.({ method: call.method, tool: call.tool, ...(call.action ? { action: call.action } : {}), status: response.status, outcome: call.outcome, ms: Math.max(0, Math.round(Date.now() - started)) });
    }
    return response;
  };
  async function handle(request: Request, call: Pick<CallLog, "method" | "tool" | "action"> & { outcome?: string }): Promise<Response> {
    if (request.method === "OPTIONS" && /\/\.well-known\/oauth-protected-resource(\/mcp)?\/?$/.test(new URL(request.url).pathname)) {
      return new Response(null, { status: 204, headers: { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Methods": "GET, OPTIONS", "Access-Control-Allow-Headers": "mcp-protocol-version, content-type" } });
    }
    if (request.method === "GET" && /\/\.well-known\/oauth-protected-resource(\/mcp)?\/?$/.test(new URL(request.url).pathname)) {
      return Response.json(protectedResourceMetadata(options.resource, options.issuer), { headers: { "Access-Control-Allow-Origin": "*", "Cache-Control": "public, max-age=300", "X-Content-Type-Options": "nosniff" } });
    }
    const origin = request.headers.get("origin");
    const headers = new Headers({ "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff", "Vary": "Origin" });
    const json = (body: { error: string } & Record<string, unknown>, status: number) => { call.outcome = body.error; return Response.json(body, { status, headers }); };
    if (origin && !options.allowedOrigins.includes(origin)) return json({ error: "origin_not_allowed" }, 403);
    if (origin) headers.set("Access-Control-Allow-Origin", origin);
    headers.set("Access-Control-Allow-Headers", "authorization, content-type, accept, mcp-protocol-version, mcp-session-id");
    headers.set("Access-Control-Allow-Methods", "POST, GET, OPTIONS");
    headers.set("Access-Control-Expose-Headers", "WWW-Authenticate, Retry-After");
    if (request.method === "OPTIONS") return new Response(null, { status: 204, headers });
    // Calls from here on are logged (preflight and discovery above are not calls).
    call.outcome = "ok";
    const challenge = (withError: boolean) => `Bearer resource_metadata="${options.resourceMetadataUrl}"${withError ? ', error="invalid_token"' : ""}`;
    const bearer = /^Bearer (\S+)$/i.exec(request.headers.get("authorization") ?? "")?.[1];
    if (!bearer) { headers.set("WWW-Authenticate", challenge(false)); return json({ error: "invalid_token", message: "Sign in to Myoquant to connect." }, 401); }
    let subject: { userId: string; clientId: string };
    try { subject = await options.verifyToken(bearer); }
    catch { headers.set("WWW-Authenticate", challenge(true)); return json({ error: "invalid_token", message: "Your Myoquant session expired. Reconnect the app." }, 401); }
    let server: ReturnType<typeof createAgentServer> | undefined;
    try {
      const grant = options.authorize ? await options.authorize(subject.userId, subject.clientId)
        : await options.resolveGrant?.(subject.userId, subject.clientId).then(tokenHash => tokenHash ? { tokenHash, identity: undefined } : null);
      if (!grant) { headers.set("WWW-Authenticate", challenge(true)); return json({ error: "invalid_token", message: "This app is not connected to Myoquant, or access was revoked." }, 401); }
      const repo = options.repository(grant.tokenHash);
      const identity = grant.identity ?? await repo.authenticate();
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
      Object.assign(call, callOf(parsedBody));
      const transport = new WebStandardStreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
      server = createAgentServer(repo, identity, options.now, new URL(options.resource).origin, options.cache ?? sharedResultCache);
      await server.connect(transport);
      const response = await transport.handleRequest(request, { parsedBody });
      // Consume the JSON response before closing transport; no live SSE/session state.
      const result = await response.arrayBuffer();
      call.outcome = outcomeOf(response.status, result);
      const outgoing = new Headers(response.headers);
      headers.forEach((value, key) => outgoing.set(key, value));
      return new Response(response.status === 202 || response.status === 204 ? null : result, { status: response.status, headers: outgoing });
    } catch (error) {
      const code = error instanceof AgentError ? error.code : "backend_error";
      const status = code === "invalid_token" ? 401 : code === "rate_limit_exceeded" ? 429 : 503;
      if (status === 401) headers.set("WWW-Authenticate", challenge(true));
      const retryAfter = status === 429 ? (error as AgentError).retryAfter ?? 60 : undefined;
      if (retryAfter !== undefined) headers.set("Retry-After", String(retryAfter));
      return json({ error: code, message: error instanceof AgentError ? error.message : "Myoquant is temporarily unavailable, so retry shortly.", ...(retryAfter !== undefined ? { retryAfter } : {}) }, status);
    } finally { await server?.close(); }
  }
}
