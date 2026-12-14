import { env, exports } from 'cloudflare:workers'
import { and, eq, inArray } from 'drizzle-orm'
import { exportJWK, generateKeyPair, SignJWT } from 'jose'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { activity, apiKeys, users } from '../server/database/schema'
import { db, deleteStoredLinks, fetch, getD1Link, setLinkStoreD1Mode } from './utils'

// Fork tests: personal API keys for MCP clients and scripts.

const TEAM = 'https://keys-test.cloudflareaccess.com'
const AUD = 'keys-test-audience'
const KID = 'keys-test-key'
const ADMIN = 'keyboss@example.com'
const EDITOR = 'keyed@example.com'
const VIEWER = 'keyvi@example.com'
const createdSlugs: string[] = []
let privateKey: CryptoKey
let fetchSpy: ReturnType<typeof vi.spyOn>

beforeAll(async () => {
  await setLinkStoreD1Mode()
  const keyPair = await generateKeyPair('RS256', { extractable: true })
  privateKey = keyPair.privateKey
  const jwks = { keys: [{ ...await exportJWK(keyPair.publicKey), alg: 'RS256', kid: KID, use: 'sig' }] }
  const realFetch = globalThis.fetch
  fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation((input, init) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
    if (url.startsWith(`${TEAM}/cdn-cgi/access/certs`))
      return Promise.resolve(Response.json(jwks))
    return realFetch(input as RequestInfo, init)
  })
  env.NUXT_CF_ACCESS_TEAM_DOMAIN = TEAM
  env.NUXT_CF_ACCESS_AUD = AUD
  env.NUXT_ADMIN_EMAILS = ADMIN
})

afterAll(async () => {
  fetchSpy.mockRestore()
  env.NUXT_CF_ACCESS_TEAM_DOMAIN = ''
  env.NUXT_CF_ACCESS_AUD = ''
  env.NUXT_ADMIN_EMAILS = ''
  env.NUXT_ADMIN_HOST = ''
  await deleteStoredLinks(createdSlugs)
  await db.delete(apiKeys).where(inArray(apiKeys.ownerEmail, [ADMIN, EDITOR, VIEWER]))
  await db.delete(users).where(inArray(users.email, [ADMIN, EDITOR, VIEWER]))
})

async function tokenFor(email: string) {
  const now = Math.floor(Date.now() / 1000)
  return await new SignJWT({ type: 'app', sub: `id-${email}`, email })
    .setProtectedHeader({ alg: 'RS256', kid: KID })
    .setIssuedAt(now)
    .setNotBefore(now)
    .setIssuer(TEAM)
    .setAudience(AUD)
    .setExpirationTime(now + 300)
    .sign(privateKey)
}

async function as(email: string, path: string, body?: unknown) {
  return fetch(path, {
    method: body === undefined ? 'GET' : 'POST',
    body: body === undefined ? undefined : JSON.stringify(body),
    headers: { 'Cf-Access-Jwt-Assertion': await tokenFor(email), ...(body === undefined ? {} : { 'Content-Type': 'application/json' }) },
  })
}

async function createKey(email: string, body: Record<string, unknown>) {
  const response = await as(email, '/api/keys/create', body)
  expect(response.status).toBe(201)
  return await response.json() as { key: string, apiKey: { id: string, name: string, prefix: string, scopes: string[] } }
}

function withKey(key: string, path: string, body?: unknown) {
  return fetch(path, {
    method: body === undefined ? 'GET' : 'POST',
    body: body === undefined ? undefined : JSON.stringify(body),
    headers: { 'Authorization': `Bearer ${key}`, 'Content-Type': 'application/json', 'Accept': 'application/json, text/event-stream', 'Mcp-Protocol-Version': '2025-11-25' },
  })
}

async function mcp(key: string, method: string, params: Record<string, unknown> = {}) {
  const response = await withKey(key, '/api/mcp', { jsonrpc: '2.0', id: 1, method, params })
  expect(response.status).toBe(200)
  // The SDK answers as JSON or as a single server-sent event, depending on negotiation.
  const text = await response.text()
  const data = text.startsWith('event:') || text.startsWith('data:')
    ? text.split('\n').filter(line => line.startsWith('data:')).map(line => line.slice(5).trim()).join('')
    : text
  return JSON.parse(data) as { result?: any, error?: any }
}

async function toolNames(key: string) {
  return ((await mcp(key, 'tools/list')).result.tools as { name: string }[]).map(tool => tool.name)
}

describe('personal API keys', () => {
  it('lets an editor create a key, shown once and stored only as a hash', async () => {
    const { key, apiKey } = await createKey(EDITOR, { name: 'Claude Code laptop' })
    expect(key).toMatch(/^snk_[A-Za-z0-9]{40}$/)
    expect(apiKey).toMatchObject({ name: 'Claude Code laptop', scopes: ['read', 'create'] })
    const [row] = await db.select().from(apiKeys).where(eq(apiKeys.id, apiKey.id))
    expect(row!.hash).not.toContain(key)
    expect(row!.hash).toMatch(/^[0-9a-f]{64}$/)

    const listed = await (await as(EDITOR, '/api/keys/list')).json() as { keys: Record<string, unknown>[] }
    expect(listed.keys.find(k => k.id === apiKey.id)).toMatchObject({ prefix: key.slice(0, 10) })
    expect(JSON.stringify(listed)).not.toContain(key)
  })

  it('creates links over MCP as its owner, tagged via-mcp, with only the granted tools', async () => {
    const { key } = await createKey(EDITOR, { name: 'Codex' })
    const tools = await toolNames(key)
    expect(tools).toEqual(expect.arrayContaining(['create_link', 'get_link', 'search_links', 'list_tags']))
    expect(tools).not.toEqual(expect.arrayContaining(['update_link']))
    expect(tools).not.toContain('delete_link')
    expect(tools).not.toContain('upsert_link')

    const slug = `mcp-key-${crypto.randomUUID()}`
    createdSlugs.push(slug)
    const call = await mcp(key, 'tools/call', { name: 'create_link', arguments: { url: 'https://example.com/from-agent', slug } })
    expect(call.result.isError).toBeFalsy()
    const stored = await getD1Link(slug)
    expect(stored).toBeTruthy()
    const [entry] = await db.select().from(activity).where(and(eq(activity.targetLabel, slug), eq(activity.action, 'link.create')))
    expect(entry).toMatchObject({ actorEmail: EDITOR, actorRole: 'editor', authMethod: 'mcp:Codex' })
    expect((entry!.after as { tags: string[] }).tags).toContain('via-mcp')
  })

  it('refuses key management, admin routes and ungranted actions', async () => {
    const { key } = await createKey(EDITOR, { name: 'limited' })
    for (const path of ['/api/keys/list', '/api/clicks/list', '/api/activity/link?slug=x', '/api/users/list'])
      expect((await withKey(key, path)).status, path).toBe(403)
    expect((await withKey(key, '/api/link/delete', { slug: 'x' })).status).toBe(403)
    expect((await withKey(key, '/api/keys/create', { name: 'minted by a key' })).status).toBe(403)
  })

  it('offers edit and delete tools only when granted', async () => {
    const { key } = await createKey(EDITOR, { name: 'full', scopes: ['create', 'edit', 'delete'] })
    expect(await toolNames(key)).toEqual(expect.arrayContaining(['create_link', 'update_link', 'upsert_link', 'delete_link']))
  })

  it('keeps viewers read-only', async () => {
    expect((await as(ADMIN, '/api/users/update', { email: VIEWER, role: 'viewer' })).status).toBe(200)
    expect((await as(VIEWER, '/api/keys/create', { name: 'nope', scopes: ['create'] })).status).toBe(403)
    const { key } = await createKey(VIEWER, { name: 'read only', scopes: [] })
    expect(await toolNames(key)).not.toContain('create_link')
    expect((await withKey(key, '/api/link/create', { url: 'https://example.com', slug: `v-${crypto.randomUUID()}` })).status).toBe(403)
  })

  it('stops working when revoked, expired or when the owner is disabled', async () => {
    const revoked = await createKey(EDITOR, { name: 'to revoke' })
    expect((await withKey(revoked.key, '/api/session')).status).toBe(200)
    expect((await as(EDITOR, '/api/keys/revoke', { id: revoked.apiKey.id })).status).toBe(200)
    expect((await withKey(revoked.key, '/api/session')).status).toBe(401)
    const [log] = await db.select().from(activity).where(and(eq(activity.targetId, revoked.apiKey.id), eq(activity.action, 'api_key.revoke')))
    expect(log).toBeTruthy()

    const expired = await createKey(EDITOR, { name: 'expired', expiresInDays: 1 })
    await db.update(apiKeys).set({ expiresAt: Math.floor(Date.now() / 1000) - 10 }).where(eq(apiKeys.id, expired.apiKey.id))
    expect((await withKey(expired.key, '/api/session')).status).toBe(401)

    // Someone else's key cannot be revoked by an editor, but an admin can.
    const other = await createKey(VIEWER, { name: 'other', scopes: [] })
    expect((await as(EDITOR, '/api/keys/revoke', { id: other.apiKey.id })).status).toBe(404)
    expect((await as(ADMIN, '/api/keys/revoke', { id: other.apiKey.id })).status).toBe(200)

    const owned = await createKey(EDITOR, { name: 'owner disabled' })
    expect((await as(ADMIN, '/api/users/update', { email: EDITOR, disabled: true })).status).toBe(200)
    expect((await withKey(owned.key, '/api/session')).status).toBe(403)
    expect((await as(ADMIN, '/api/users/update', { email: EDITOR, disabled: false })).status).toBe(200)
  })

  it('passes only active keys through the public-host gate', async () => {
    const { key } = await createKey(EDITOR, { name: 'gate' })
    env.NUXT_ADMIN_HOST = 'admin.example.test'
    env.NUXT_NOT_FOUND_REDIRECT = 'https://notfound.example.com/'
    try {
      const ok = await exports.default.fetch(new Request('http://localhost/api/session', { redirect: 'manual', headers: { Authorization: `Bearer ${key}` } }))
      expect(ok.status).toBe(200)
      const bad = await exports.default.fetch(new Request('http://localhost/api/session', { redirect: 'manual', headers: { Authorization: 'Bearer snk_notarealkeyatallxxxxxxxxxxxxxxxxxxxxxxxxxx' } }))
      expect(bad.status).toBe(302)
      expect(bad.headers.get('location')).toBe('https://notfound.example.com/')
    }
    finally {
      env.NUXT_ADMIN_HOST = ''
      env.NUXT_NOT_FOUND_REDIRECT = ''
    }
  })
})
