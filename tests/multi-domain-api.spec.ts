import { env, exports } from 'cloudflare:workers'
import { eq, inArray } from 'drizzle-orm'
import { exportJWK, generateKeyPair, SignJWT } from 'jose'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { clicks, linkLocks, settings, users } from '../server/database/schema'
import { db, deleteStoredLinks, fetch, fetchWithAuth, getD1Link, getStoredLink, postJson, putJson, setLinkStoreD1Mode, TEST_PNG_BYTES } from './utils'

// Fork tests: the API, MCP and dashboard features across several short-link domains (NUXT_DOMAINS).
// Redirects and isolation are covered in multi-domain.spec.ts.

const MAIN = 'links.example.com'
const EXTRA = 'go.example.org'
const OTHER = 'other.example.net'

const MAIN_NOT_FOUND = 'https://www.example.com/missing'
const EXTRA_NOT_FOUND = 'https://www.example.org/missing'

const BROWSER_UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1'
const SETTING_KEYS = ['qr-style', `qr-style@${EXTRA}`, 'bio', `bio@${EXTRA}`]

const createdKeys = new Set<string>()

function id() {
  return crypto.randomUUID().slice(0, 8)
}

function onExtra(slug: string) {
  return `@${EXTRA}/${slug}`
}

/** Remembers both names of a slug for cleanup. */
function newSlug(prefix: string) {
  const slug = `${prefix}-${id()}`
  createdKeys.add(slug)
  createdKeys.add(onExtra(slug))
  return slug
}

/** A request to the Worker as if it arrived on `host`. */
function at(host: string, path: string, headers: Record<string, string> = {}) {
  return exports.default.fetch(new Request(`http://${host}${path}`, { redirect: 'manual', headers: { 'User-Agent': BROWSER_UA, ...headers } }))
}

async function location(host: string, slug: string) {
  return (await at(host, `/${slug}`)).headers.get('location')
}

function configure() {
  env.NUXT_SHORT_LINK_ORIGIN = `https://${MAIN}`
  env.NUXT_NOT_FOUND_REDIRECT = MAIN_NOT_FOUND
  env.NUXT_DOMAINS = JSON.stringify({ [MAIN]: { default: true }, [EXTRA]: { notFound: EXTRA_NOT_FOUND } })
}

async function json<T>(response: Response, status = 200): Promise<T> {
  const text = await response.text()
  expect(response.status, text).toBe(status)
  return JSON.parse(text) as T
}

async function getJson<T>(path: string): Promise<T> {
  return await json<T>(await fetchWithAuth(path))
}

interface LinkBody { link: { id: string, slug: string, url: string }, shortLink: string, status?: string }

async function createLink(body: Record<string, unknown>) {
  return await json<LinkBody>(await postJson('/api/link/create', body), 201)
}

/** The same slug on both domains. */
async function createPair(prefix: string, extra: Record<string, unknown> = {}) {
  const slug = newSlug(prefix)
  const key = onExtra(slug)
  const main = await createLink({ slug, url: `https://example.com/${slug}`, ...extra })
  const other = await createLink({ slug, domain: EXTRA, url: `https://example.org/${slug}`, ...extra })
  return { slug, key, main: main.link, extra: other.link }
}

interface ImportBody {
  success: number
  skipped: number
  failed: number
  successItems: { index: number, slug: string }[]
  skippedItems: { index: number, slug: string }[]
  failedItems: { index: number, slug: string, reason: string }[]
}

async function importLinks(links: unknown[]) {
  return await json<ImportBody>(await postJson('/api/link/import', { version: '1.0', links }))
}

interface ExportedLink { slug: string, url: string, id: string }

async function exportAll(query = '') {
  const found: ExportedLink[] = []
  let cursor: string | undefined
  do {
    const page = await getJson<{ links: ExportedLink[], cursor?: string, list_complete: boolean }>(`/api/link/export?${query}${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ''}`)
    found.push(...page.links)
    cursor = page.list_complete ? undefined : page.cursor
  } while (cursor)
  return found
}

/**
 * Removes the per-domain settings. Saving through the API first drops the Worker's 30 second
 * settings cache, so deleting the rows afterwards leaves nothing stale for other suites.
 */
async function resetSettings() {
  configure()
  for (const name of ['qr-style', 'bio']) {
    for (const query of ['', `?domain=${EXTRA}`]) {
      const body = name === 'bio' ? { enabled: false, path: `unused-${id()}` } : {}
      await json(await postJson(`/api/settings/${name}${query}`, body))
    }
  }
  await db.delete(settings).where(inArray(settings.key, SETTING_KEYS))
}

beforeAll(async () => {
  await setLinkStoreD1Mode()
})

beforeEach(() => {
  env.NUXT_PUBLIC_LINK_PROXY_ENABLED = 'false'
  configure()
})

afterEach(() => {
  env.NUXT_DOMAINS = ''
  env.NUXT_SHORT_LINK_ORIGIN = ''
  env.NUXT_NOT_FOUND_REDIRECT = ''
  env.NUXT_CLICK_LOG = 'false'
})

afterAll(async () => {
  await deleteStoredLinks([...createdKeys])
})

describe('upsert with a domain', () => {
  it('creates on that domain, reports a repeat as existing, and keeps the default domain separate', async () => {
    const slug = newSlug('up')
    const body = { slug, domain: EXTRA, url: 'https://example.org/upsert' }

    const first = await json<LinkBody>(await postJson('/api/link/upsert', body), 201)
    expect(first).toMatchObject({ status: 'created', link: { slug: onExtra(slug) }, shortLink: `https://${EXTRA}/${slug}` })

    const second = await json<LinkBody>(await postJson('/api/link/upsert', body))
    expect(second).toMatchObject({ status: 'existing', link: { id: first.link.id, slug: onExtra(slug) } })

    const plain = await json<LinkBody>(await postJson('/api/link/upsert', { slug, url: 'https://example.com/upsert' }), 201)
    expect(plain).toMatchObject({ status: 'created', link: { slug }, shortLink: `https://${MAIN}/${slug}` })
    expect(plain.link.id).not.toBe(first.link.id)
    expect(await location(EXTRA, slug)).toBe('https://example.org/upsert')
    expect(await location(MAIN, slug)).toBe('https://example.com/upsert')
  })

  it('refuses a domain that is not configured', async () => {
    const slug = newSlug('up-bad')
    const response = await postJson('/api/link/upsert', { slug, domain: OTHER, url: 'https://example.net/x' })
    expect(response.status).toBe(422)
    expect(await getD1Link(`@${OTHER}/${slug}`)).toBeNull()
    expect(await getD1Link(slug)).toBeNull()
  })
})

describe('import with domains', () => {
  it('puts domain fields, full names and plain rows on the right domains', async () => {
    const byField = newSlug('imp-field')
    const byName = newSlug('imp-name')
    const plain = newSlug('imp-plain')
    const result = await importLinks([
      { slug: byField, domain: EXTRA, url: 'https://example.org/by-field' },
      { slug: onExtra(byName), url: 'https://example.org/by-name' },
      { slug: plain, url: 'https://example.com/plain' },
    ])

    expect(result).toMatchObject({ success: 3, skipped: 0, failed: 0 })
    expect(result.successItems.map(item => item.slug)).toEqual([onExtra(byField), onExtra(byName), plain])
    expect(await location(EXTRA, byField)).toBe('https://example.org/by-field')
    expect(await location(EXTRA, byName)).toBe('https://example.org/by-name')
    expect(await location(MAIN, plain)).toBe('https://example.com/plain')
    expect(await getD1Link(byField)).toBeNull()
    expect(await getD1Link(byName)).toBeNull()
    expect(await getD1Link(onExtra(plain))).toBeNull()
  })

  it('fails rows for unconfigured domains without stopping the others', async () => {
    const bad = newSlug('imp-bad')
    const badName = newSlug('imp-badname')
    const good = newSlug('imp-good')
    const result = await importLinks([
      { slug: bad, domain: OTHER, url: 'https://example.net/bad' },
      { slug: `@${OTHER}/${badName}`, url: 'https://example.net/bad-name' },
      { slug: good, domain: EXTRA, url: 'https://example.org/good' },
    ])

    expect(result).toMatchObject({ success: 1, skipped: 0, failed: 2 })
    expect(result.failedItems.map(item => item.index)).toEqual([0, 1])
    for (const item of result.failedItems)
      expect(item.reason).toContain(OTHER)
    expect(await location(EXTRA, good)).toBe('https://example.org/good')
    for (const key of [bad, `@${OTHER}/${bad}`, `@${OTHER}/${badName}`])
      expect(await getD1Link(key), key).toBeNull()
  })

  it('counts a duplicate only when the name exists on the same domain', async () => {
    const mainTaken = newSlug('imp-dup-main')
    const extraTaken = newSlug('imp-dup-extra')
    await createLink({ slug: mainTaken, url: 'https://example.com/taken' })
    await createLink({ slug: extraTaken, domain: EXTRA, url: 'https://example.org/taken' })

    const result = await importLinks([
      { slug: mainTaken, domain: EXTRA, url: 'https://example.org/new' },
      { slug: extraTaken, url: 'https://example.com/new' },
      { slug: mainTaken, url: 'https://example.com/again' },
      { slug: extraTaken, domain: EXTRA, url: 'https://example.org/again' },
    ])

    expect(result).toMatchObject({ success: 2, skipped: 2, failed: 0 })
    expect(result.skippedItems.map(item => item.slug)).toEqual([mainTaken, onExtra(extraTaken)])
    expect(await location(MAIN, mainTaken)).toBe('https://example.com/taken')
    expect(await location(EXTRA, mainTaken)).toBe('https://example.org/new')
    expect(await location(MAIN, extraTaken)).toBe('https://example.com/new')
    expect(await location(EXTRA, extraTaken)).toBe('https://example.org/taken')
  })
})

describe('export with domains', () => {
  it('exports full names from every domain, or one domain only', async () => {
    const { slug, key } = await createPair('exp')

    const all = (await exportAll()).map(link => link.slug)
    expect(all).toEqual(expect.arrayContaining([slug, key]))

    const extra = (await exportAll(`domain=${EXTRA}`)).map(link => link.slug)
    expect(extra).toContain(key)
    expect(extra.every(item => item.startsWith(`@${EXTRA}/`))).toBe(true)

    const main = (await exportAll(`domain=${MAIN}`)).map(link => link.slug)
    expect(main).toContain(slug)
    expect(main.some(item => item.startsWith('@'))).toBe(false)

    expect((await fetchWithAuth(`/api/link/export?domain=${OTHER}`)).status).toBe(400)
  })

  it('round-trips an export back through import', async () => {
    const { slug, key, main, extra } = await createPair('round')
    const exported = (await exportAll()).filter(link => link.slug === slug || link.slug === key)
    expect(exported).toHaveLength(2)

    await deleteStoredLinks([slug, key])
    expect(await location(MAIN, slug)).toBe(MAIN_NOT_FOUND)
    expect(await location(EXTRA, slug)).toBe(EXTRA_NOT_FOUND)

    expect(await importLinks(exported)).toMatchObject({ success: 2, skipped: 0, failed: 0 })
    expect(await location(MAIN, slug)).toBe(`https://example.com/${slug}`)
    expect(await location(EXTRA, slug)).toBe(`https://example.org/${slug}`)
    expect((await getD1Link(slug))?.id).toBe(main.id)
    expect((await getD1Link(key))?.id).toBe(extra.id)
  })
})

describe('edit and delete', () => {
  it('leaves the namesake untouched in both directions, with separate cache entries', async () => {
    const { slug, key } = await createPair('edit')
    // Warm the cache through a redirect on each host.
    expect(await location(MAIN, slug)).toBe(`https://example.com/${slug}`)
    expect(await location(EXTRA, slug)).toBe(`https://example.org/${slug}`)
    expect(await getStoredLink(slug)).toMatchObject({ slug, url: `https://example.com/${slug}` })
    expect(await getStoredLink(key)).toMatchObject({ slug: key, url: `https://example.org/${slug}` })

    expect((await putJson('/api/link/edit', { slug: key, url: 'https://example.org/edited' })).status).toBe(201)
    expect(await getStoredLink(slug)).toMatchObject({ url: `https://example.com/${slug}` })
    expect(await location(MAIN, slug)).toBe(`https://example.com/${slug}`)
    expect(await location(EXTRA, slug)).toBe('https://example.org/edited')

    expect((await putJson('/api/link/edit', { slug, url: 'https://example.com/edited' })).status).toBe(201)
    expect(await getStoredLink(key)).toMatchObject({ url: 'https://example.org/edited' })
    expect(await location(MAIN, slug)).toBe('https://example.com/edited')
    expect(await location(EXTRA, slug)).toBe('https://example.org/edited')

    expect((await postJson('/api/link/delete', { slug: key })).status).toBeLessThan(300)
    expect(await getStoredLink(key)).toBeNull()
    expect(await getStoredLink(slug)).toMatchObject({ url: 'https://example.com/edited' })
    expect(await location(MAIN, slug)).toBe('https://example.com/edited')
    expect(await location(EXTRA, slug)).toBe(EXTRA_NOT_FOUND)
  })
})

describe('activity and history', () => {
  interface Entry { action: string, targetId: string, targetLabel: string }

  async function history(name: string) {
    return (await getJson<{ history: Entry[] }>(`/api/activity/link?slug=${encodeURIComponent(name)}`)).history
  }

  it('labels entries with the full name and keeps each history to its own link', async () => {
    const { slug, key, main, extra } = await createPair('hist')
    expect((await putJson('/api/link/edit', { slug: key, url: 'https://example.org/hist-2' })).status).toBe(201)

    const extraHistory = await history(key)
    expect(extraHistory.map(entry => [entry.action, entry.targetLabel, entry.targetId])).toEqual([['link.update', key, extra.id], ['link.create', key, extra.id]])
    const mainHistory = await history(slug)
    expect(mainHistory.map(entry => [entry.action, entry.targetLabel, entry.targetId])).toEqual([['link.create', slug, main.id]])

    // A deleted link is still found by its full name.
    expect((await postJson('/api/link/delete', { slug: key })).status).toBeLessThan(300)
    expect((await history(key)).map(entry => [entry.action, entry.targetLabel])).toEqual([['link.delete', key], ['link.update', key], ['link.create', key]])
    expect((await history(slug)).map(entry => entry.action)).toEqual(['link.create'])

    const log = (await getJson<{ activity: Entry[] }>(`/api/activity/list?q=${slug}`)).activity
    expect(log.map(entry => [entry.action, entry.targetLabel])).toEqual([['link.delete', key], ['link.update', key], ['link.create', key], ['link.create', slug]])
  })
})

describe('deleted links and restore', () => {
  interface Deleted { activityId: number, linkId: string, slug: string, slugTaken: boolean }

  async function deletedEntries(...names: string[]) {
    const { deleted } = await getJson<{ deleted: Deleted[] }>('/api/activity/deleted?limit=200')
    return names.map(name => deleted.filter(entry => entry.slug === name))
  }

  async function deletePair(prefix: string) {
    const pair = await createPair(prefix)
    for (const slug of [pair.slug, pair.key])
      expect((await postJson('/api/link/delete', { slug })).status).toBeLessThan(300)
    return pair
  }

  it('lists both namesakes and restores only the chosen one on its own host', async () => {
    const { slug, key, extra } = await deletePair('restore')
    const [mainDeleted, extraDeleted] = await deletedEntries(slug, key)
    expect(mainDeleted).toHaveLength(1)
    expect(extraDeleted).toHaveLength(1)
    expect(mainDeleted![0]!.slugTaken).toBe(false)
    expect(extraDeleted![0]!.slugTaken).toBe(false)

    const restored = await json<LinkBody>(await postJson('/api/link/restore', { activityId: extraDeleted![0]!.activityId }))
    expect(restored).toMatchObject({ link: { id: extra.id, slug: key }, shortLink: `https://${EXTRA}/${slug}` })
    expect(await location(EXTRA, slug)).toBe(`https://example.org/${slug}`)
    expect(await location(MAIN, slug)).toBe(MAIN_NOT_FOUND)
    expect(await getD1Link(slug)).toBeNull()

    const [mainAfter, extraAfter] = await deletedEntries(slug, key)
    expect(mainAfter).toHaveLength(1)
    expect(mainAfter![0]!.slugTaken).toBe(false)
    expect(extraAfter).toHaveLength(0)
  })

  it('judges whether a slug is taken per domain', async () => {
    const { slug, key } = await deletePair('taken')
    await createLink({ slug: key, url: 'https://example.org/replacement' })

    const [mainDeleted, extraDeleted] = await deletedEntries(slug, key)
    expect(mainDeleted![0]!.slugTaken).toBe(false)
    expect(extraDeleted![0]!.slugTaken).toBe(true)

    expect((await postJson('/api/link/restore', { activityId: extraDeleted![0]!.activityId })).status).toBe(409)
    expect((await postJson('/api/link/restore', { activityId: mainDeleted![0]!.activityId })).status).toBe(200)
    expect(await location(MAIN, slug)).toBe(`https://example.com/${slug}`)
    expect(await location(EXTRA, slug)).toBe('https://example.org/replacement')
  })
})

describe('link locks', () => {
  // Locks only stop non-admins, and the site token is an admin: sign in as an Access editor.
  const TEAM = 'https://multi-domain-test.cloudflareaccess.com'
  const AUD = 'multi-domain-test-audience'
  const KID = 'multi-domain-test-key'
  const EDITOR = 'multi-domain-editor@example.com'
  let privateKey: CryptoKey
  let fetchSpy: ReturnType<typeof vi.spyOn>
  const lockedIds: string[] = []

  beforeAll(async () => {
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
  })

  afterAll(async () => {
    fetchSpy.mockRestore()
    env.NUXT_CF_ACCESS_TEAM_DOMAIN = ''
    env.NUXT_CF_ACCESS_AUD = ''
    if (lockedIds.length)
      await db.delete(linkLocks).where(inArray(linkLocks.linkId, lockedIds))
    await db.delete(users).where(eq(users.email, EDITOR))
  })

  async function asEditor(method: string, path: string, body: unknown) {
    const now = Math.floor(Date.now() / 1000)
    const token = await new SignJWT({ type: 'app', sub: `id-${EDITOR}`, email: EDITOR })
      .setProtectedHeader({ alg: 'RS256', kid: KID })
      .setIssuedAt(now)
      .setNotBefore(now)
      .setIssuer(TEAM)
      .setAudience(AUD)
      .setExpirationTime(now + 300)
      .sign(privateKey)
    return fetch(path, { method, body: JSON.stringify(body), headers: { 'Cf-Access-Jwt-Assertion': token, 'Content-Type': 'application/json' } })
  }

  it('locks one domain\'s link and not its namesake', async () => {
    const { slug, key, extra } = await createPair('lock')
    lockedIds.push(extra.id)
    const { lock } = await json<{ lock: { slug: string, linkId: string } }>(await postJson('/api/link/lock', { slug: key, reason: 'Printed' }))
    expect(lock).toMatchObject({ slug: key, linkId: extra.id })

    const { locks } = await getJson<{ locks: { slug: string, linkId: string }[] }>('/api/locks/list')
    expect(locks.filter(item => item.slug === key || item.slug === slug)).toEqual([expect.objectContaining({ slug: key, linkId: extra.id })])

    expect((await asEditor('PUT', '/api/link/edit', { slug: key, url: 'https://example.org/hijack' })).status).toBe(423)
    expect((await asEditor('POST', '/api/link/delete', { slug: key })).status).toBe(423)
    expect(await location(EXTRA, slug)).toBe(`https://example.org/${slug}`)

    expect((await asEditor('PUT', '/api/link/edit', { slug, url: 'https://example.com/allowed' })).status).toBe(201)
    expect(await location(MAIN, slug)).toBe('https://example.com/allowed')
    expect((await asEditor('POST', '/api/link/delete', { slug })).status).toBeLessThan(300)

    expect((await postJson('/api/link/unlock', { slug: key })).status).toBe(200)
    expect((await asEditor('PUT', '/api/link/edit', { slug: key, url: 'https://example.org/unlocked' })).status).toBe(201)
  })
})

describe('qr style per domain', () => {
  interface Style { style: { foreground: string }, configured: boolean }

  beforeEach(resetSettings)
  afterAll(async () => {
    await resetSettings()
    env.NUXT_DOMAINS = ''
    env.NUXT_SHORT_LINK_ORIGIN = ''
    env.NUXT_NOT_FOUND_REDIRECT = ''
  })

  const read = (query = '') => getJson<Style>(`/api/settings/qr-style${query}`)

  it('reports nothing saved on a domain even when the default domain has a style', async () => {
    await json(await postJson('/api/settings/qr-style', { foreground: '#111111' }))
    expect(await read()).toMatchObject({ configured: true, style: { foreground: '#111111' } })
    expect(await read(`?domain=${MAIN}`)).toMatchObject({ configured: true, style: { foreground: '#111111' } })
    expect(await read(`?domain=${EXTRA}`)).toMatchObject({ configured: false, style: { foreground: '#000000' } })
  })

  it('saves each domain\'s style without changing the other', async () => {
    await json(await postJson(`/api/settings/qr-style?domain=${EXTRA}`, { foreground: '#222222' }))
    expect(await read()).toMatchObject({ configured: false, style: { foreground: '#000000' } })
    expect(await read(`?domain=${EXTRA}`)).toMatchObject({ configured: true, style: { foreground: '#222222' } })

    await json(await postJson('/api/settings/qr-style', { foreground: '#333333' }))
    expect(await read(`?domain=${EXTRA}`)).toMatchObject({ style: { foreground: '#222222' } })
    expect(await read()).toMatchObject({ style: { foreground: '#333333' } })
  })

  it('answers 400 for an unknown domain', async () => {
    expect((await fetchWithAuth(`/api/settings/qr-style?domain=${OTHER}`)).status).toBe(400)
    expect((await postJson(`/api/settings/qr-style?domain=${OTHER}`, { foreground: '#444444' })).status).toBe(400)
    expect(await read()).toMatchObject({ configured: false })
  })
})

describe('links page per domain', () => {
  beforeEach(resetSettings)
  afterAll(async () => {
    await resetSettings()
    env.NUXT_DOMAINS = ''
    env.NUXT_SHORT_LINK_ORIGIN = ''
    env.NUXT_NOT_FOUND_REDIRECT = ''
  })

  function page(path: string, title: string, slug: string) {
    return { enabled: true, path, title, buttons: [{ label: 'Go', slug }] }
  }

  async function served(host: string, path: string, title: string) {
    const response = await at(host, `/${path}`)
    return response.status === 200 && (await response.text()).includes(title)
  }

  it('serves each domain\'s page on its own host only', async () => {
    const { slug } = await createPair('bio-host')
    const extraPath = `extra-page-${id()}`
    const mainPath = `main-page-${id()}`
    await json(await postJson(`/api/settings/bio?domain=${EXTRA}`, page(extraPath, 'Extra Kitchen', slug)))

    expect(await served(EXTRA, extraPath, 'Extra Kitchen')).toBe(true)
    expect(await served(MAIN, extraPath, 'Extra Kitchen')).toBe(false)
    expect(await location(MAIN, extraPath)).toBe(MAIN_NOT_FOUND)

    await json(await postJson('/api/settings/bio', page(mainPath, 'Main Kitchen', slug)))
    expect(await served(MAIN, mainPath, 'Main Kitchen')).toBe(true)
    expect(await served(EXTRA, mainPath, 'Main Kitchen')).toBe(false)
    expect(await location(EXTRA, mainPath)).toBe(EXTRA_NOT_FOUND)
    expect(await served(EXTRA, extraPath, 'Extra Kitchen')).toBe(true)

    expect(await getJson(`/api/settings/bio?domain=${EXTRA}`)).toMatchObject({ configured: true, page: { path: extraPath, title: 'Extra Kitchen' } })
    expect(await getJson('/api/settings/bio')).toMatchObject({ configured: true, page: { path: mainPath, title: 'Main Kitchen' } })
  })

  it('only accepts buttons that are links of that domain', async () => {
    const mainOnly = newSlug('bio-main')
    const extraOnly = newSlug('bio-extra')
    await createLink({ slug: mainOnly, url: 'https://example.com/bio' })
    await createLink({ slug: extraOnly, domain: EXTRA, url: 'https://example.org/bio' })
    const path = `buttons-${id()}`

    expect((await postJson(`/api/settings/bio?domain=${EXTRA}`, page(path, 'Buttons', mainOnly))).status).toBe(422)
    expect((await postJson('/api/settings/bio', page(path, 'Buttons', extraOnly))).status).toBe(422)
    expect((await postJson(`/api/settings/bio?domain=${EXTRA}`, page(path, 'Buttons', extraOnly))).status).toBe(200)
    expect((await postJson('/api/settings/bio', page(path, 'Buttons', mainOnly))).status).toBe(200)
  })

  it('rejects a page path only when it is a link slug on the same domain', async () => {
    const mainOnly = newSlug('bio-path-main')
    const extraOnly = newSlug('bio-path-extra')
    await createLink({ slug: mainOnly, url: 'https://example.com/path' })
    await createLink({ slug: extraOnly, domain: EXTRA, url: 'https://example.org/path' })

    expect((await postJson(`/api/settings/bio?domain=${EXTRA}`, page(extraOnly, 'Clash', extraOnly))).status).toBe(409)
    expect((await postJson('/api/settings/bio', page(mainOnly, 'Clash', mainOnly))).status).toBe(409)

    expect((await postJson(`/api/settings/bio?domain=${EXTRA}`, page(mainOnly, 'Extra Allowed', extraOnly))).status).toBe(200)
    expect((await postJson('/api/settings/bio', page(extraOnly, 'Main Allowed', mainOnly))).status).toBe(200)
    expect(await served(EXTRA, mainOnly, 'Extra Allowed')).toBe(true)
    expect(await served(MAIN, extraOnly, 'Main Allowed')).toBe(true)
    // The same paths on the other host are still the short links.
    expect(await location(MAIN, mainOnly)).toBe('https://example.com/path')
    expect(await location(EXTRA, extraOnly)).toBe('https://example.org/path')
  })
})

describe('click log API with domains', () => {
  let slug: string
  let key: string

  beforeAll(async () => {
    configure()
    env.NUXT_CLICK_LOG = 'true'
    ;({ slug, key } = await createPair('clicks'))
    await at(MAIN, `/${slug}`, { 'Accept-Language': 'en', 'CF-Connecting-IP': '203.0.113.61' })
    await at(EXTRA, `/${slug}`, { 'Accept-Language': 'en', 'CF-Connecting-IP': '203.0.113.62' })
    for (let i = 0; ; i++) {
      const rows = await db.select().from(clicks).where(inArray(clicks.slug, [slug, key]))
      if (rows.length >= 2)
        break
      if (i >= 50)
        throw new Error(`expected 2 clicks for ${slug}, got ${rows.length}`)
      await new Promise(resolve => setTimeout(resolve, 20))
    }
  })

  interface Rows { clicks: { slug: string, host: string }[] }
  interface Groups { data: { value: string, clicks: number }[] }

  const counts = (body: Groups) => Object.fromEntries(body.data.map(item => [item.value, item.clicks]))

  it('separates list, summary and breakdown by domain', async () => {
    for (const [domain, name] of [[MAIN, slug], [EXTRA, key]] as const) {
      const list = await getJson<Rows>(`/api/clicks/list?q=${slug}&domain=${domain}`)
      expect(list.clicks.map(row => [row.slug, row.host])).toEqual([[name, domain]])
      expect(await getJson(`/api/clicks/summary?q=${slug}&domain=${domain}`)).toMatchObject({ clicks: 1, ips: 1 })
      expect(counts(await getJson<Groups>(`/api/clicks/breakdown?q=${slug}&domain=${domain}&dimension=slug`))).toEqual({ [name]: 1 })
    }
    expect(await getJson(`/api/clicks/summary?q=${slug}`)).toMatchObject({ clicks: 2, ips: 2 })
  })

  it('groups by domain and host, and filters by host', async () => {
    for (const dimension of ['domain', 'host'])
      expect(counts(await getJson<Groups>(`/api/clicks/breakdown?q=${slug}&dimension=${dimension}`)), dimension).toEqual({ [MAIN]: 1, [EXTRA]: 1 })

    for (const [host, name] of [[MAIN, slug], [EXTRA, key]] as const) {
      const list = await getJson<Rows>(`/api/clicks/list?q=${slug}&host=${host}`)
      expect(list.clicks.map(row => row.slug)).toEqual([name])
    }
    expect((await getJson<Rows>(`/api/clicks/list?q=${slug}&host=${OTHER}`)).clicks).toHaveLength(0)
  })

  it('exports a host column and honours the domain filter', async () => {
    const csv = async (query: string) => {
      const response = await fetchWithAuth(`/api/clicks/export?q=${slug}${query}`)
      expect(response.status).toBe(200)
      return (await response.text()).trim().split('\n').map(line => line.split(','))
    }
    const all = await csv('')
    const host = all[0]!.indexOf('host')
    expect(host).toBeGreaterThan(-1)
    expect(all).toHaveLength(3)

    const extra = await csv(`&domain=${EXTRA}`)
    expect(extra).toHaveLength(2)
    // The user agent (last column) contains a comma, but every column before it does not.
    expect(extra[1]![host]).toBe(EXTRA)
    // The CSV formula guard prefixes values starting with `@`, so full link names carry a quote.
    expect(extra[1]![all[0]!.indexOf('slug')]).toBe(`'${key}`)
  })

  it('answers 400 for an unknown domain', async () => {
    for (const path of ['list?', 'summary?', 'heatmap?', 'export?', 'breakdown?dimension=domain&'])
      expect((await fetchWithAuth(`/api/clicks/${path}domain=${OTHER}`)).status, path).toBe(400)
  })
})

describe('stats API with domains', () => {
  beforeEach(configure)

  const endpoints = [
    '/api/stats/counters?',
    '/api/stats/views?unit=day&',
    '/api/stats/metrics?type=browser&',
    '/api/stats/heatmap?',
    '/api/stats/export?',
    '/api/logs/events?',
    '/api/logs/locations?',
  ]

  it.each(endpoints)('%s accepts each configured domain', async (endpoint) => {
    for (const domain of [MAIN, EXTRA])
      expect((await fetchWithAuth(`${endpoint}domain=${domain}`)).status).toBe(200)
  })

  it.each(endpoints)('%s answers 400 for an unknown domain', async (endpoint) => {
    expect((await fetchWithAuth(`${endpoint}domain=${OTHER}`)).status).toBe(400)
  })
})

describe('mcp with domains', () => {
  interface ToolResult { isError?: boolean, content: { text: string }[], structuredContent: any }

  async function callTool(name: string, args: Record<string, unknown> = {}): Promise<ToolResult> {
    const response = await fetchWithAuth('/api/mcp', {
      method: 'POST',
      body: JSON.stringify({ jsonrpc: '2.0', id: crypto.randomUUID(), method: 'tools/call', params: { name, arguments: args } }),
      headers: { 'Content-Type': 'application/json', 'Accept': 'application/json, text/event-stream', 'Mcp-Protocol-Version': '2025-11-25' },
    })
    expect(response.status).toBe(200)
    let text = await response.text()
    if (response.headers.get('content-type')?.includes('text/event-stream'))
      text = text.split('\n').find(line => line.startsWith('data:'))!.slice(5)
    return (JSON.parse(text) as { result: ToolResult }).result
  }

  async function succeed(name: string, args: Record<string, unknown> = {}) {
    const result = await callTool(name, args)
    expect(result.isError, result.content[0]?.text).toBeUndefined()
    return result.structuredContent
  }

  it('lists both domains', async () => {
    expect((await succeed('list_domains')).domains).toEqual([
      { domain: MAIN, origin: `https://${MAIN}`, default: true },
      { domain: EXTRA, origin: `https://${EXTRA}`, default: false },
    ])
  })

  it('creates on a domain and reads, updates and deletes only that link by its full name', async () => {
    const slug = newSlug('mcp')
    const key = onExtra(slug)
    await succeed('create_link', { slug, url: 'https://example.com/mcp' })
    const created = await succeed('create_link', { slug, domain: EXTRA, url: 'https://example.org/mcp' })
    expect(created).toMatchObject({ link: { slug: key }, shortLink: `https://${EXTRA}/${slug}` })

    expect(await succeed('get_link', { slug: key })).toMatchObject({ slug: key, url: 'https://example.org/mcp' })
    expect(await succeed('get_link', { slug })).toMatchObject({ slug, url: 'https://example.com/mcp' })

    await succeed('update_link', { slug: key, url: 'https://example.org/mcp-2' })
    expect(await location(EXTRA, slug)).toBe('https://example.org/mcp-2')
    expect(await location(MAIN, slug)).toBe('https://example.com/mcp')

    expect(await succeed('delete_link', { slug: key })).toMatchObject({ slug: key, deleted: true })
    expect((await callTool('get_link', { slug: key })).isError).toBe(true)
    expect(await location(EXTRA, slug)).toBe(EXTRA_NOT_FOUND)
    expect(await location(MAIN, slug)).toBe('https://example.com/mcp')
  })

  it('upserts on a domain', async () => {
    const slug = newSlug('mcp-up')
    const args = { slug, domain: EXTRA, url: 'https://example.org/mcp-upsert' }
    expect(await succeed('upsert_link', args)).toMatchObject({ status: 'created', link: { slug: onExtra(slug) } })
    expect(await succeed('upsert_link', args)).toMatchObject({ status: 'existing', link: { slug: onExtra(slug) } })
    expect(await getD1Link(slug)).toBeNull()
  })

  it('lists, searches and counts by domain', async () => {
    const { slug, key } = await createPair('mcp-list')

    const extra = (await succeed('list_links', { domain: EXTRA, limit: 1000 })).links.map((link: { slug: string }) => link.slug)
    expect(extra).toContain(key)
    expect(extra.every((item: string) => item.startsWith(`@${EXTRA}/`))).toBe(true)
    const main = (await succeed('list_links', { domain: MAIN, limit: 1000 })).links.map((link: { slug: string }) => link.slug)
    expect(main).toContain(slug)
    expect(main.some((item: string) => item.startsWith('@'))).toBe(false)

    expect((await succeed('search_links', { q: slug, domain: EXTRA })).links.map((link: { slug: string }) => link.slug)).toEqual([key])
    expect((await succeed('count_links', { q: slug })).count).toBe(2)
    expect((await succeed('count_links', { q: slug, domain: EXTRA })).count).toBe(1)
    expect((await succeed('count_links', { q: slug, domain: MAIN })).count).toBe(1)

    const unknown = await callTool('list_links', { domain: OTHER })
    expect(unknown.isError).toBe(true)
    expect(unknown.content[0]!.text).toContain('400')
  })
})

describe('tags across domains', () => {
  it('counts links from both domains', async () => {
    const tag = `tag-${id()}`
    await createPair('tagged', { tags: [tag] })
    const tags = await getJson<{ name: string, count: number }[]>('/api/link/tags')
    expect(tags).toContainEqual({ name: tag, count: 2 })
  })
})

describe('image upload', () => {
  it('accepts a full link name and files the image under its slug', async () => {
    const slug = newSlug('upload')
    const form = new FormData()
    form.append('file', new File([TEST_PNG_BYTES], 'test.png', { type: 'image/png' }))
    form.append('slug', onExtra(slug))

    let key: string | undefined
    try {
      const data = await json<{ url: string, key: string }>(await fetchWithAuth('/api/upload/image', { method: 'POST', body: form }))
      key = data.key
      expect(data.key).toMatch(new RegExp(`^images/${slug}/[\\w-]+\\.png$`))
      expect(data.url).toBe(`/_assets/${data.key}`)
    }
    finally {
      if (key)
        await env.R2.delete(key)
    }
  })
})
