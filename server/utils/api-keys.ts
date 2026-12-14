import type { H3Event } from 'h3'
import type { ApiKeyScope } from '#shared/schemas/admin'
import { eq } from 'drizzle-orm'
import { drizzle } from 'drizzle-orm/d1'
import { apiKeys } from '../database/schema'

// Fork: personal API keys. A key acts as its owner, capped by the owner's current role and
// by the key's scopes. Reading is always allowed; create / edit / delete must be granted.

export const API_KEY_PREFIX = 'snk_'
const KEY_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789'

export interface ApiKeyContext {
  id: string
  name: string
  ownerEmail: string
  scopes: ApiKeyScope[]
}

/** Paths an API key may call. Everything else is refused, including key management. */
const API_KEY_PATHS = ['/api/mcp', '/api/link/create', '/api/link/query', '/api/link/search', '/api/link/list', '/api/link/tags', '/api/verify', '/api/session']

/** Scope each MCP tool needs. Tools not listed need `read`. */
const MCP_TOOL_SCOPES: Record<string, ApiKeyScope> = {
  create_link: 'create',
  update_link: 'edit',
  upsert_link: 'edit',
  delete_link: 'delete',
}

export function generateApiKey(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(40))
  return API_KEY_PREFIX + [...bytes].map(byte => KEY_ALPHABET[byte % KEY_ALPHABET.length]).join('')
}

export async function hashApiKey(key: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(key))
  return [...new Uint8Array(digest)].map(byte => byte.toString(16).padStart(2, '0')).join('')
}

export function parseScopes(value: string | null | undefined): ApiKeyScope[] {
  const scopes = String(value || '').split(',').map(scope => scope.trim()).filter(Boolean) as ApiKeyScope[]
  return ['read', ...scopes.filter(scope => scope !== 'read')]
}

const lastUsedTouched = new Map<string, number>()

/** Looks up an active key by its plaintext value. Updates last-used at most every 5 minutes. */
export async function findActiveApiKey(event: H3Event, key: string): Promise<ApiKeyContext | null> {
  if (!key.startsWith(API_KEY_PREFIX) || key.length > 128)
    return null
  const db = drizzle(event.context.cloudflare.env.DB)
  const [row] = await db.select().from(apiKeys).where(eq(apiKeys.hash, await hashApiKey(key))).limit(1)
  const now = Math.floor(Date.now() / 1000)
  if (!row || row.revokedAt || (row.expiresAt && row.expiresAt <= now))
    return null

  if (now - (lastUsedTouched.get(row.id) ?? 0) > 300) {
    lastUsedTouched.set(row.id, now)
    const touch = db.update(apiKeys).set({ lastUsedAt: now }).where(eq(apiKeys.id, row.id)).catch(() => {})
    event.context.cloudflare.context?.waitUntil?.(touch)
  }
  return { id: row.id, name: row.name, ownerEmail: row.ownerEmail, scopes: parseScopes(row.scopes) }
}

export function getApiKey(event: H3Event): ApiKeyContext | null {
  return (event.context.apiKey as ApiKeyContext | undefined) ?? null
}

export function isApiKeyPathAllowed(pathname: string): boolean {
  return API_KEY_PATHS.some(path => pathname === path || pathname.startsWith(`${path}/`))
}

/** Whether the caller may use a scope: needs the role for it, and the key (if any) must grant it. */
export function hasScope(event: H3Event, scope: ApiKeyScope): boolean {
  if (scope !== 'read' && !hasRole(getActor(event).role, 'editor'))
    return false
  const key = getApiKey(event)
  return !key || key.scopes.includes(scope)
}

export function isMcpToolAllowed(event: H3Event, toolName: string): boolean {
  return hasScope(event, MCP_TOOL_SCOPES[toolName] ?? 'read')
}

/** Tag added to links created with an API key, so they are easy to find and review. */
export function agentTagFor(event: H3Event): string | null {
  if (!getApiKey(event))
    return null
  return getRequestURL(event).pathname.startsWith('/api/mcp') ? 'via-mcp' : 'via-api'
}
