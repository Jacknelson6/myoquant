/** OAuth scopes the authorization server (Supabase Auth) accepts. Myoquant's own permissions
 * (data:read, plans:write, ...) are chosen on the consent page, not requested as OAuth scopes:
 * Supabase rejects unknown scopes, and MCP clients request whatever this list advertises. */
export const OAUTH_SCOPES = ["openid", "offline_access"] as const;

export function protectedResourceMetadata(resource: string, issuer: string) {
  return { resource, authorization_servers: [issuer], scopes_supported: [...OAUTH_SCOPES], bearer_methods_supported: ["header"], resource_name: "Myoquant" };
}
