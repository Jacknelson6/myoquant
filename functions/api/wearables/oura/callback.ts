import { proxyOuraCallback, type ProxyContext } from "../../../../cloudflare/mcp-proxy";

// Cloudflare Pages route: the Oura OAuth callback (spec #52).
export const onRequest = (context: ProxyContext) => proxyOuraCallback(context);
