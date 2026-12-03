import { proxyToMcp, type ProxyContext } from "../../../cloudflare/mcp-proxy";

// Cloudflare Pages route: OAuth protected-resource metadata, which MCP clients read to find the sign-in server.
export const onRequest = (context: ProxyContext) => proxyToMcp(context, "/.well-known/oauth-protected-resource");
