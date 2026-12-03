import { proxyToMcp, type ProxyContext } from "../../cloudflare/mcp-proxy";

// Cloudflare Pages route: the MCP endpoint itself.
export const onRequest = (context: ProxyContext) => proxyToMcp(context, "");
