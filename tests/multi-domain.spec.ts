import { env, exports } from 'cloudflare:workers'
import { eq } from 'drizzle-orm'
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest'
import { clicks } from '../server/database/schema'
import { db, deleteStoredLinks, fetchWithAuth, getD1Link, postJson, putJson, setLinkStoreD1Mode } from './utils'

// Fork tests: several short-link domains on one instance (NUXT_DOMAINS), each with its own links.

const MAIN = 'links.example.com'
const EXTRA = 'go.example.org'
const OTHER = 'other.example.net'

const MAIN_HOME = 'https://www.example.com/'
const MAIN_NOT_FOUND = 'https://www.example.com/missing'
const EXTRA_HOME = 'https://www.example.org/'
const EXTRA_NOT_FOUND = 'https://www.example.org/missing'

const BROWSER_UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1'
const BOT_UA = 'Googlebot/2.1 (+http://www.google.com/bot.html)'

const createdKeys: string[] = []

function id() {
  return crypto.randomUUID().slice(0, 8)
}

/** A request to the Worker as if it arrived on `host`. */
function at(host: string, path: string, headers: Record<string, string> = {}) {
  return exports.default.fetch(new Request(`http://${host}${path}`, { redirect: 'manual', headers: { 'User-Agent': BROWSER_UA, ...headers } }))
}

function configure(domains: unknown, options: { origin?: string } = {}) {
  env.NUXT_SHORT_LINK_ORIGIN = options.origin ?? `https://${MAIN}`
  env.NUXT_PUBLIC_HOME_URL = MAIN_HOME
  env.NUXT_NOT_FOUND_REDIRECT = MAIN_NOT_FOUND
  env.NUXT_DOMAINS = typeof domains === 'string' ? domains : JSON.stringify(domains)
}

/** Both domains listed: hosts outside them serve nothing. */
function twoDomains(extra: Record<string, unknown> = { home: EXTRA_HOME, notFound: EXTRA_NOT_FOUND }) {
  configure({ [MAIN]: { default: true }, [EXTRA]: extra })
}

async function createLink(body: Record<string, unknown>) {
  const response = await postJson('/api/link/create', body)
  const text = await response.text()
  expect(response.status, text).toBe(201)
  const { link, shortLink } = JSON.parse(text) as { link: { slug: string, url: string }, shortLink: string }
  createdKeys.push(link.slug)
  return { link, shortLink }
}

async function waitForClicks(key: string, count: number) {
  for (let i = 0; i < 50; i++) {
    const rows = await db.select().from(clicks).where(eq(clicks.slug, key))
    if (rows.length >= count)
      return rows
    await new Promise(resolve => setTimeout(resolve, 20))
  }
  throw new Error(`expected ${count} clicks for ${key}`)
}

beforeAll(async () => {
  await setLinkStoreD1Mode()
})

afterEach(() => {
  env.NUXT_DOMAINS = ''
  env.NUXT_SHORT_LINK_ORIGIN = ''
  env.NUXT_PUBLIC_HOME_URL = ''
  env.NUXT_NOT_FOUND_REDIRECT = ''
  env.NUXT_GTM_ID = ''
  env.NUXT_ADMIN_HOST = ''
  env.NUXT_CLICK_LOG = 'false'
  env.NUXT_REDIRECT_WITH_QUERY = 'false'
})

afterAll(async () => {
  await deleteStoredLinks(createdKeys)
})

describe('links are separate per domain', () => {
  it('lets the same slug be a different link on each domain', async () => {
    twoDomains()
    const slug = `sale-${id()}`
    const main = await createLink({ slug, url: 'https://example.com/main-sale' })
    const extra = await createLink({ slug, domain: EXTRA, url: 'https://example.org/extra-sale' })

    expect(main.link.slug).toBe(slug)
    expect(main.shortLink).toBe(`https://${MAIN}/${slug}`)
    expect(extra.link.slug).toBe(`@${EXTRA}/${slug}`)
    expect(extra.shortLink).toBe(`https://${EXTRA}/${slug}`)

    expect((await at(MAIN, `/${slug}`)).headers.get('location')).toBe('https://example.com/main-sale')
    expect((await at(EXTRA, `/${slug}`)).headers.get('location')).toBe('https://example.org/extra-sale')
  })

  it('never opens a link of one domain on the other, in either direction', async () => {
    twoDomains()
    const mainOnly = `main-only-${id()}`
    const extraOnly = `extra-only-${id()}`
    await createLink({ slug: mainOnly, url: 'https://example.com/main-only' })
    await createLink({ slug: extraOnly, domain: EXTRA, url: 'https://example.org/extra-only' })

    const onExtra = await at(EXTRA, `/${mainOnly}`)
    expect(onExtra.status).toBe(302)
    expect(onExtra.headers.get('location')).toBe(EXTRA_NOT_FOUND)

    const onMain = await at(MAIN, `/${extraOnly}`)
    expect(onMain.status).toBe(302)
    expect(onMain.headers.get('location')).toBe(MAIN_NOT_FOUND)

    expect((await at(MAIN, `/${mainOnly}`)).headers.get('location')).toBe('https://example.com/main-only')
    expect((await at(EXTRA, `/${extraOnly}`)).headers.get('location')).toBe('https://example.org/extra-only')
  })

  it('keeps staff-tagged links on their own domain too', async () => {
    twoDomains()
    const mainStaff = `staff-${id()}`
    const extraStaff = `staff-${id()}`
    await createLink({ slug: mainStaff, url: 'https://docs.example.com/main-rota', tags: ['internal'] })
    await createLink({ slug: extraStaff, domain: EXTRA, url: 'https://docs.example.org/extra-rota', tags: ['internal'] })

    expect((await at(EXTRA, `/${mainStaff}`)).headers.get('location')).toBe(EXTRA_NOT_FOUND)
    expect((await at(MAIN, `/${extraStaff}`)).headers.get('location')).toBe(MAIN_NOT_FOUND)
    expect((await at(MAIN, `/${mainStaff}`)).headers.get('location')).toBe('https://docs.example.com/main-rota')
    expect((await at(EXTRA, `/${extraStaff}`)).headers.get('location')).toBe('https://docs.example.org/extra-rota')
  })

  it('cannot reach another domain\'s link by writing its stored name in the path', async () => {
    twoDomains()
    const slug = `key-${id()}`
    await createLink({ slug, domain: EXTRA, url: 'https://example.org/secret' })

    for (const path of [`/@${EXTRA}/${slug}`, `/%40${EXTRA}/${slug}`, `/@${EXTRA}%2F${slug}`, `/${EXTRA}/${slug}`]) {
      for (const host of [MAIN, EXTRA]) {
        const response = await at(host, path)
        expect(response.headers.get('location'), `${host}${path}`).not.toBe('https://example.org/secret')
        expect(response.status, `${host}${path}`).not.toBe(301)
        expect(await response.text(), `${host}${path}`).not.toContain('example.org/secret')
      }
    }
  })

  it('matches slugs and hosts whatever their case, and serves subdomains of a domain', async () => {
    twoDomains()
    const slug = `mixed-${id()}`
    await createLink({ slug, url: 'https://example.com/mixed-main' })
    await createLink({ slug: slug.toUpperCase(), domain: EXTRA.toUpperCase(), url: 'https://example.org/mixed-extra' })

    expect((await at(EXTRA, `/${slug.toUpperCase()}`)).headers.get('location')).toBe('https://example.org/mixed-extra')
    expect((await at('GO.Example.ORG', `/${slug}`)).headers.get('location')).toBe('https://example.org/mixed-extra')
    expect((await at(`www.${EXTRA}`, `/${slug}`)).headers.get('location')).toBe('https://example.org/mixed-extra')
    expect((await at(MAIN, `/${slug.toUpperCase()}`)).headers.get('location')).toBe('https://example.com/mixed-main')
    expect((await at(`next.${MAIN}`, `/${slug}`)).headers.get('location')).toBe('https://example.com/mixed-main')
  })

  it('answers bots with the link of the domain they asked', async () => {
    twoDomains({ home: EXTRA_HOME, notFound: EXTRA_NOT_FOUND, gtmId: 'GTM-EXTRA22' })
    env.NUXT_GTM_ID = 'GTM-MAIN111'
    const slug = `bot-${id()}`
    await createLink({ slug, url: 'https://example.com/bot-main' })
    await createLink({ slug, domain: EXTRA, url: 'https://example.org/bot-extra' })

    const main = await at(MAIN, `/${slug}`, { 'User-Agent': BOT_UA })
    expect(main.status).toBe(301)
    expect(main.headers.get('location')).toBe('https://example.com/bot-main')

    const extra = await at(EXTRA, `/${slug}`, { 'User-Agent': BOT_UA })
    expect(extra.status).toBe(301)
    expect(extra.headers.get('location')).toBe('https://example.org/bot-extra')

    const missing = await at(EXTRA, `/nothing-${id()}`, { 'User-Agent': BOT_UA })
    expect(missing.headers.get('location')).toBe(EXTRA_NOT_FOUND)
  })
})

describe('home page and unknown links per domain', () => {
  it('sends / to each domain\'s own home page', async () => {
    twoDomains()
    const main = await at(MAIN, '/')
    expect(main.status).toBe(302)
    expect(main.headers.get('location')).toBe(MAIN_HOME)

    for (const path of ['/', '/?utm_source=poster']) {
      const extra = await at(EXTRA, path)
      expect(extra.status, path).toBe(302)
      expect(extra.headers.get('location'), path).toBe(EXTRA_HOME)
    }
  })

  it('sends unknown links to each domain\'s own page', async () => {
    twoDomains()
    const slug = `nothing-${id()}`
    expect((await at(MAIN, `/${slug}`)).headers.get('location')).toBe(MAIN_NOT_FOUND)
    expect((await at(EXTRA, `/${slug}`)).headers.get('location')).toBe(EXTRA_NOT_FOUND)
    expect((await at(EXTRA, `/${slug}/deeper.pdf`)).headers.get('location')).toBe(EXTRA_NOT_FOUND)
  })

  it('never falls back to the default domain\'s pages when an extra domain has none', async () => {
    twoDomains({})
    const home = await at(EXTRA, '/')
    expect(home.status).toBe(404)
    expect(home.headers.get('location')).toBeNull()

    const missing = await at(EXTRA, `/nothing-${id()}`)
    expect(missing.status).toBe(404)
    expect(missing.headers.get('location')).toBeNull()

    twoDomains({ notFound: EXTRA_NOT_FOUND })
    expect((await at(EXTRA, '/')).headers.get('location')).toBe(EXTRA_NOT_FOUND)
  })

  it('never shows the dashboard or the API on an extra domain behind the admin host', async () => {
    twoDomains()
    const slug = `gated-${id()}`
    await createLink({ slug, domain: EXTRA, url: 'https://example.org/gated' })
    env.NUXT_ADMIN_HOST = `admin.${MAIN}`

    expect((await at(EXTRA, '/')).headers.get('location')).toBe(EXTRA_HOME)
    expect((await at(MAIN, '/')).headers.get('location')).toBe(MAIN_HOME)
    for (const path of ['/dashboard', '/dashboard/links', '/api/link/list', '/sink.png', '/_nuxt/entry.js', '/some/unknown/page']) {
      const extra = await at(EXTRA, path)
      expect(extra.status, path).toBe(302)
      expect(extra.headers.get('location'), path).toBe(EXTRA_NOT_FOUND)
      const main = await at(MAIN, path)
      expect(main.headers.get('location'), path).toBe(MAIN_NOT_FOUND)
    }

    for (const path of [`/@${EXTRA}/${slug}`, `/%40${EXTRA}/${slug}`]) {
      expect((await at(MAIN, path)).headers.get('location'), path).toBe(MAIN_NOT_FOUND)
      expect((await at(EXTRA, path)).headers.get('location'), path).toBe(EXTRA_NOT_FOUND)
    }
    expect((await at(EXTRA, `/${slug}`)).headers.get('location')).toBe('https://example.org/gated')
    expect((await at(MAIN, `/${slug}`)).headers.get('location')).toBe(MAIN_NOT_FOUND)
  })
})

describe('tracking per domain', () => {
  it('uses each domain\'s own container, and none where a domain has none', async () => {
    twoDomains()
    env.NUXT_GTM_ID = 'GTM-MAIN111'
    const slug = `track-${id()}`
    await createLink({ slug, url: 'https://example.com/track-main' })
    await createLink({ slug, domain: EXTRA, url: 'https://example.org/track-extra' })

    const main = await at(MAIN, `/${slug}`)
    expect(main.status).toBe(200)
    const mainHtml = await main.text()
    expect(mainHtml).toContain('"GTM-MAIN111"')
    expect(mainHtml).toContain(`"shortlink_slug":"${slug}"`)
    expect(mainHtml).not.toContain('shortlink_domain')

    // The extra domain has no container: a plain redirect, and never the default domain's tag.
    const extra = await at(EXTRA, `/${slug}`)
    expect(extra.status).toBe(301)
    expect(extra.headers.get('location')).toBe('https://example.org/track-extra')

    twoDomains({ home: EXTRA_HOME, notFound: EXTRA_NOT_FOUND, gtmId: 'GTM-EXTRA22' })
    const tracked = await at(EXTRA, `/${slug}`)
    expect(tracked.status).toBe(200)
    const html = await tracked.text()
    expect(html).toContain('"GTM-EXTRA22"')
    expect(html).not.toContain('GTM-MAIN111')
    expect(html).toContain(`"shortlink_slug":"${slug}"`)
    expect(html).toContain(`"shortlink_domain":"${EXTRA}"`)
    expect(html).toContain('example.org/track-extra')
  })

  it('applies a domain\'s own list of tags that skip the tracking page', async () => {
    twoDomains({ home: EXTRA_HOME, notFound: EXTRA_NOT_FOUND, gtmId: 'GTM-EXTRA22', gtmSkipTags: 'crew' })
    const crew = `crew-${id()}`
    const internal = `internal-${id()}`
    await createLink({ slug: crew, domain: EXTRA, url: 'https://example.org/crew', tags: ['crew'] })
    await createLink({ slug: internal, domain: EXTRA, url: 'https://example.org/internal', tags: ['internal'] })

    expect((await at(EXTRA, `/${crew}`)).status).toBe(301)
    expect((await at(EXTRA, `/${internal}`)).status).toBe(200)
  })
})

describe('qr scans and the click log', () => {
  it('keeps the query string and records which domain a click belongs to', async () => {
    twoDomains()
    env.NUXT_CLICK_LOG = 'true'
    env.NUXT_REDIRECT_WITH_QUERY = 'true'
    const slug = `qr-${id()}`
    await createLink({ slug, url: 'https://example.com/qr-main' })
    await createLink({ slug, domain: EXTRA, url: 'https://example.org/qr-extra' })

    const extra = await at(EXTRA, `/${slug}?qr=1&utm_medium=qr_code`)
    const location = new URL(extra.headers.get('location')!)
    expect(location.origin + location.pathname).toBe('https://example.org/qr-extra')
    expect(location.searchParams.get('utm_medium')).toBe('qr_code')

    const main = await at(MAIN, `/${slug}?qr=1`)
    expect(new URL(main.headers.get('location')!).pathname).toBe('/qr-main')

    const [extraClick] = await waitForClicks(`@${EXTRA}/${slug}`, 1)
    expect(extraClick).toMatchObject({ slug: `@${EXTRA}/${slug}`, host: EXTRA, trigger: 'qr' })
    const [mainClick] = await waitForClicks(slug, 1)
    expect(mainClick).toMatchObject({ slug, host: MAIN, trigger: 'qr' })
  })
})

describe('hosts outside the configured domains', () => {
  it('serve nothing when every domain is listed', async () => {
    twoDomains()
    const slug = `strict-${id()}`
    await createLink({ slug, url: 'https://example.com/strict' })

    for (const path of [`/${slug}`, '/', `/nothing-${id()}`]) {
      const response = await at(OTHER, path)
      expect(response.headers.get('location'), path).toBeNull()
      expect(response.status, path).not.toBe(301)
      expect(response.status, path).not.toBe(302)
    }

    env.NUXT_ADMIN_HOST = `admin.${MAIN}`
    for (const path of [`/${slug}`, '/', '/dashboard', '/robots.txt']) {
      const response = await at(OTHER, path)
      expect(response.status, path).toBe(404)
      expect(response.headers.get('location'), path).toBeNull()
    }
  })

  it('keep serving the default domain\'s links when it is not listed', async () => {
    configure({ [EXTRA]: { home: EXTRA_HOME, notFound: EXTRA_NOT_FOUND } })
    const slug = `open-${id()}`
    await createLink({ slug, url: 'https://example.com/open' })

    expect((await at(OTHER, `/${slug}`)).headers.get('location')).toBe('https://example.com/open')
    expect((await at(OTHER, '/')).headers.get('location')).toBe(MAIN_HOME)
    expect((await at(EXTRA, `/${slug}`)).headers.get('location')).toBe(EXTRA_NOT_FOUND)
  })
})

describe('one domain only', () => {
  it('behaves as before when no domains are configured', async () => {
    env.NUXT_PUBLIC_HOME_URL = MAIN_HOME
    env.NUXT_NOT_FOUND_REDIRECT = MAIN_NOT_FOUND
    const slug = `single-${id()}`
    const { link, shortLink } = await createLink({ slug, url: 'https://example.com/single' })
    expect(link.slug).toBe(slug)
    expect(shortLink).toBe(`http://localhost/${slug}`)

    for (const host of ['localhost', MAIN, EXTRA, OTHER]) {
      const response = await at(host, `/${slug}`)
      expect(response.status, host).toBe(301)
      expect(response.headers.get('location'), host).toBe('https://example.com/single')
      expect((await at(host, '/')).headers.get('location'), host).toBe(MAIN_HOME)
      expect((await at(host, `/nothing-${id()}`)).headers.get('location'), host).toBe(MAIN_NOT_FOUND)
    }

    const stored = await getD1Link(slug)
    expect(stored?.slug).toBe(slug)
  })

  it('refuses links for a domain that is not configured', async () => {
    const slug = `orphan-${id()}`
    for (const body of [{ slug, domain: EXTRA, url: 'https://example.org/x' }, { slug: `@${EXTRA}/${slug}`, url: 'https://example.org/x' }]) {
      const response = await postJson('/api/link/create', body)
      expect(response.status).toBe(422)
    }
    expect(await getD1Link(`@${EXTRA}/${slug}`)).toBeNull()

    twoDomains()
    const response = await postJson('/api/link/create', { slug, domain: OTHER, url: 'https://example.net/x' })
    expect(response.status).toBe(422)
  })

  it('serves only the default domain when the domain settings cannot be read', async () => {
    twoDomains()
    const slug = `broken-${id()}`
    await createLink({ slug, url: 'https://example.com/broken-main' })
    await createLink({ slug, domain: EXTRA, url: 'https://example.org/broken-extra' })

    for (const broken of ['{not json', '["go.example.org"]', JSON.stringify({ [EXTRA]: { homepage: EXTRA_HOME } }), JSON.stringify({ [EXTRA]: { home: 'javascript:alert(1)' } })]) {
      configure(broken)
      expect((await at(MAIN, `/${slug}`)).headers.get('location'), broken).toBe('https://example.com/broken-main')
      expect((await at(MAIN, '/')).headers.get('location'), broken).toBe(MAIN_HOME)
      for (const host of [EXTRA, OTHER]) {
        const response = await at(host, `/${slug}`)
        expect(response.headers.get('location'), `${broken} ${host}`).toBeNull()
        const home = await at(host, '/')
        expect(home.headers.get('location'), `${broken} ${host}`).toBeNull()
      }
    }
  })
})

describe('addressing links through the API', () => {
  it('addresses a link by one name and never touches its namesake on another domain', async () => {
    twoDomains()
    const slug = `api-${id()}`
    const key = `@${EXTRA}/${slug}`
    await createLink({ slug, url: 'https://example.com/api-main' })
    await createLink({ slug: key, url: 'https://example.org/api-extra' })

    const duplicate = await postJson('/api/link/create', { slug, domain: EXTRA, url: 'https://example.org/again' })
    expect(duplicate.status).toBe(409)

    const edited = await putJson('/api/link/edit', { slug: key, url: 'https://example.org/api-extra-2' })
    expect(edited.status).toBe(201)
    expect((await at(EXTRA, `/${slug}`)).headers.get('location')).toBe('https://example.org/api-extra-2')
    expect((await at(MAIN, `/${slug}`)).headers.get('location')).toBe('https://example.com/api-main')

    const queried = await fetchWithAuth(`/api/link/query?slug=${encodeURIComponent(key)}`)
    expect(queried.status).toBe(200)
    expect(await queried.json()).toMatchObject({ slug: key, url: 'https://example.org/api-extra-2' })

    const removed = await postJson('/api/link/delete', { slug })
    expect(removed.status).toBeLessThan(300)
    expect((await at(MAIN, `/${slug}`)).headers.get('location')).toBe(MAIN_NOT_FOUND)
    expect((await at(EXTRA, `/${slug}`)).headers.get('location')).toBe('https://example.org/api-extra-2')
  })

  it('folds the default domain\'s own name back to the plain slug and rejects mixed-up names', async () => {
    twoDomains()
    const slug = `fold-${id()}`
    const { link } = await createLink({ slug: `@${MAIN}/${slug}`, url: 'https://example.com/fold' })
    expect(link.slug).toBe(slug)
    expect((await at(MAIN, `/${slug}`)).headers.get('location')).toBe('https://example.com/fold')

    const conflict = await postJson('/api/link/create', { slug: `@${EXTRA}/${slug}`, domain: MAIN, url: 'https://example.com/x' })
    expect(conflict.status).toBe(400)
    for (const bad of [`@${EXTRA}/dashboard/x`, `@${EXTRA}/`, `@/x`, `@${EXTRA}`, `x@${EXTRA}/y`]) {
      const response = await postJson('/api/link/create', { slug: bad, url: 'https://example.com/x' })
      expect(response.status, bad).toBe(400)
    }
  })

  it('lists, searches and counts links by domain', async () => {
    twoDomains()
    const slug = `list-${id()}`
    await createLink({ slug, url: `https://example.com/${slug}` })
    await createLink({ slug, domain: EXTRA, url: `https://example.org/${slug}` })

    async function slugs(query: string) {
      const found: string[] = []
      let cursor: string | undefined
      do {
        const response = await fetchWithAuth(`/api/link/list?limit=100&${query}${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ''}`)
        expect(response.status).toBe(200)
        const page = await response.json() as { links: { slug: string }[], cursor?: string, list_complete: boolean }
        found.push(...page.links.map(link => link.slug))
        cursor = page.list_complete ? undefined : page.cursor
      } while (cursor)
      return found
    }

    const extra = await slugs(`domain=${EXTRA}`)
    expect(extra).toContain(`@${EXTRA}/${slug}`)
    expect(extra.every(item => item.startsWith(`@${EXTRA}/`))).toBe(true)

    const main = await slugs(`domain=${MAIN}`)
    expect(main).toContain(slug)
    expect(main.some(item => item.startsWith('@'))).toBe(false)

    const all = await slugs('sort=az')
    expect(all).toEqual(expect.arrayContaining([slug, `@${EXTRA}/${slug}`]))

    const search = await fetchWithAuth(`/api/link/search?q=${slug}&domain=${EXTRA}`)
    expect((await search.json() as { slug: string }[]).map(item => item.slug)).toEqual([`@${EXTRA}/${slug}`])

    const countAll = await (await fetchWithAuth('/api/link/count')).json() as { count: number }
    const countMain = await (await fetchWithAuth(`/api/link/count?domain=${MAIN}`)).json() as { count: number }
    const countExtra = await (await fetchWithAuth(`/api/link/count?domain=${EXTRA}`)).json() as { count: number }
    expect(countMain.count + countExtra.count).toBe(countAll.count)
    expect(countExtra.count).toBeGreaterThanOrEqual(1)

    expect((await fetchWithAuth(`/api/link/list?domain=${OTHER}`)).status).toBe(400)
  })

  it('tells the dashboard which domains exist', async () => {
    twoDomains()
    const session = await (await fetchWithAuth('/api/session')).json() as { domains: unknown[] }
    expect(session.domains).toEqual([
      { domain: MAIN, origin: `https://${MAIN}`, default: true },
      { domain: EXTRA, origin: `https://${EXTRA}`, default: false },
    ])

    env.NUXT_DOMAINS = ''
    env.NUXT_SHORT_LINK_ORIGIN = ''
    const single = await (await fetchWithAuth('/api/session')).json() as { domains: unknown[] }
    expect(single.domains).toEqual([{ domain: 'localhost', origin: 'http://localhost', default: true }])
  })
})
