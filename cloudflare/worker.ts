// Cloudflare Workers entry (wrangler.jsonc): static assets from out/, plus the /mcp and Oura callback forwarders.
// Only the MCP and callback paths run this code (assets.run_worker_first); every page and file is served
// straight from static assets, which costs no Worker requests.
import { proxyOuraCallback, proxyToMcp } from "./mcp-proxy";

interface Env {
  ASSETS: { fetch(request: Request): Promise<Response> };
  NEXT_PUBLIC_SUPABASE_URL?: string;
  MYOQUANT_MCP_FUNCTION_URL?: string;
  MYOQUANT_WEARABLES_FUNCTION_URL?: string;
}

const worker = {
  async fetch(request: Request, env: Env): Promise<Response> {
    const { pathname } = new URL(request.url);
    const vars = { NEXT_PUBLIC_SUPABASE_URL: env.NEXT_PUBLIC_SUPABASE_URL, MYOQUANT_MCP_FUNCTION_URL: env.MYOQUANT_MCP_FUNCTION_URL, MYOQUANT_WEARABLES_FUNCTION_URL: env.MYOQUANT_WEARABLES_FUNCTION_URL };
    if (pathname === "/mcp" || pathname.startsWith("/mcp/")) return proxyToMcp({ request, env: vars }, "");
    if (pathname.startsWith("/.well-known/oauth-protected-resource")) return proxyToMcp({ request, env: vars }, "/.well-known/oauth-protected-resource");
    if (pathname === "/api/wearables/oura/callback") return proxyOuraCallback({ request, env: vars });
    return env.ASSETS.fetch(request);
  },
};

export default worker;
