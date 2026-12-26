import { normalizeDomain } from './link-key'

// Fork: multi-domain short links. Pure settings parsing, shared by the Worker gate and the app.
//
// NUXT_DOMAINS is a JSON object keyed by hostname:
//
//   {
//     "example.com":    { "default": true },
//     "go.example.org": { "home": "https://www.example.org/", "notFound": "https://www.example.org/", "gtmId": "GTM-XXXX" }
//   }
//
// - Each extra domain has its own links, home page, unknown-link page and tracking container.
//   Nothing is inherited from the default domain: a missing `home` or `notFound` answers 404 and a
//   missing `gtmId` means no tracking page.
// - The default domain keeps the instance-wide settings (NUXT_PUBLIC_HOME_URL, NUXT_NOT_FOUND_REDIRECT,
//   NUXT_GTM_ID, NUXT_BIO_HOME); its entry may override them. It is the entry marked `default`, or
//   the host of NUXT_SHORT_LINK_ORIGIN.
// - A subdomain belongs to its closest configured domain (`www.go.example.org` → `go.example.org`).
// - When the default domain is listed, hosts outside every listed domain serve no links at all.
//   When it is not listed, such hosts keep serving the default domain's links, as before.
// - When the value cannot be read, only the default domain is served.

export interface DomainSettings {
  /** Lowercase hostname without a port; empty when the default domain has no known name. */
  domain: string
  isDefault: boolean
  /** Origin for showing, copying and QR-encoding links; empty = the origin of the current request. */
  origin: string
  /** Where `/` goes; empty = unknown-link answer on extra domains, the app's own page on the default one. */
  home: string
  /** Where unknown links go; empty = 404. */
  notFound: string
  gtmId: string
  /** Comma-separated tags that skip the tracking page; null = the instance-wide list. */
  gtmSkipTags: string | null
  /** Serve the links page on `/`. */
  bioHome: boolean
}

export interface DomainConfig {
  /** At least one extra domain is configured. */
  multi: boolean
  /** Hosts outside every configured domain serve no links. */
  strict: boolean
  /** Why NUXT_DOMAINS was ignored, if it was. */
  error: string | null
  default: DomainSettings
  extra: DomainSettings[]
}

export interface DomainDefaults {
  shortLinkOrigin?: unknown
  home?: unknown
  notFound?: unknown
  gtmId?: unknown
  bioHome?: unknown
}

export type HostMatch
  = | { kind: 'default', settings: DomainSettings }
    | { kind: 'domain', settings: DomainSettings }
    | { kind: 'unknown', settings: null }

const ENTRY_KEYS = new Set(['default', 'origin', 'home', 'notFound', 'gtmId', 'gtmSkipTags', 'bioHome'])

function text(value: unknown): string {
  return typeof value === 'string' ? value.trim() : ''
}

function isTrue(value: unknown): boolean {
  return value === true || value === 'true'
}

function httpUrl(value: unknown, field: string, domain: string): string {
  const url = text(value)
  if (!url)
    return ''
  try {
    const parsed = new URL(url)
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:')
      return url
  }
  catch {}
  throw new Error(`${domain}: "${field}" must be an http(s) URL`)
}

function originOf(value: unknown): string {
  try {
    const parsed = new URL(text(value))
    return parsed.protocol === 'http:' || parsed.protocol === 'https:' ? parsed.origin : ''
  }
  catch {
    return ''
  }
}

function hostOf(value: unknown): string {
  try {
    return normalizeDomain(new URL(text(value)).hostname) || ''
  }
  catch {
    return ''
  }
}

function defaultSettings(defaults: DomainDefaults): DomainSettings {
  return {
    domain: hostOf(defaults.shortLinkOrigin),
    isDefault: true,
    origin: originOf(defaults.shortLinkOrigin),
    home: text(defaults.home),
    notFound: text(defaults.notFound),
    gtmId: text(defaults.gtmId),
    gtmSkipTags: null,
    bioHome: isTrue(defaults.bioHome),
  }
}

function readEntries(raw: unknown): [string, Record<string, unknown>][] {
  let value = raw
  if (typeof value === 'string') {
    try {
      value = JSON.parse(value)
    }
    catch {
      throw new Error('not valid JSON')
    }
  }
  if (!value || typeof value !== 'object' || Array.isArray(value))
    throw new Error('expected a JSON object keyed by hostname')

  const seen = new Set<string>()
  return Object.entries(value as Record<string, unknown>).map(([key, entry]) => {
    const domain = normalizeDomain(key)
    if (!domain || key.includes(':'))
      throw new Error(`"${key}" is not a hostname`)
    if (seen.has(domain))
      throw new Error(`"${domain}" is listed twice`)
    seen.add(domain)
    if (!entry || typeof entry !== 'object' || Array.isArray(entry))
      throw new Error(`${domain}: expected an object of settings`)
    const unknownKey = Object.keys(entry).find(name => !ENTRY_KEYS.has(name))
    if (unknownKey)
      throw new Error(`${domain}: unknown setting "${unknownKey}"`)
    return [domain, entry as Record<string, unknown>]
  })
}

function buildConfig(raw: unknown, defaults: DomainDefaults): DomainConfig {
  const fallback = defaultSettings(defaults)
  const entries = readEntries(raw)
  const marked = entries.filter(([, entry]) => isTrue(entry.default))
  if (marked.length > 1)
    throw new Error('only one domain can be the default')
  const defaultDomain = marked[0]?.[0] ?? fallback.domain
  let defaultListed = false

  const config: DomainConfig = { multi: false, strict: false, error: null, default: { ...fallback, domain: defaultDomain }, extra: [] }
  for (const [domain, entry] of entries) {
    const gtmId = text(entry.gtmId)
    if (gtmId && !/^GTM-[A-Z0-9]+$/.test(gtmId))
      throw new Error(`${domain}: "gtmId" must look like GTM-XXXXXXX`)
    const origin = text(entry.origin) ? originOf(entry.origin) : ''
    if (text(entry.origin) && !origin)
      throw new Error(`${domain}: "origin" must be an http(s) origin`)
    const home = httpUrl(entry.home, 'home', domain)
    const notFound = httpUrl(entry.notFound, 'notFound', domain)
    const gtmSkipTags = typeof entry.gtmSkipTags === 'string' ? entry.gtmSkipTags : null

    if (domain === defaultDomain) {
      defaultListed = true
      config.default = {
        domain,
        isDefault: true,
        origin: origin || fallback.origin || `https://${domain}`,
        home: 'home' in entry ? home : fallback.home,
        notFound: 'notFound' in entry ? notFound : fallback.notFound,
        gtmId: 'gtmId' in entry ? gtmId : fallback.gtmId,
        gtmSkipTags,
        bioHome: 'bioHome' in entry ? isTrue(entry.bioHome) : fallback.bioHome,
      }
    }
    else {
      config.extra.push({ domain, isDefault: false, origin: origin || `https://${domain}`, home, notFound, gtmId, gtmSkipTags, bioHome: isTrue(entry.bioHome) })
    }
  }
  config.multi = config.extra.length > 0
  config.strict = defaultListed
  return config
}

let cached: { signature: string, config: DomainConfig } | null = null

/** Reads NUXT_DOMAINS (a JSON string, or the object the runtime already parsed it into). Never throws. */
export function parseDomainConfig(raw: unknown, defaults: DomainDefaults = {}): DomainConfig {
  const fallback = defaultSettings(defaults)
  if (raw === undefined || raw === null || raw === '' || (typeof raw === 'string' && !raw.trim()))
    return { multi: false, strict: false, error: null, default: fallback, extra: [] }

  const signature = JSON.stringify([raw, fallback])
  if (cached?.signature === signature)
    return cached.config
  let config: DomainConfig
  try {
    config = buildConfig(raw, defaults)
  }
  catch (error) {
    // Serve only what is certainly the default domain: no other host may fall back to its links.
    config = { multi: false, strict: !!fallback.domain, error: `NUXT_DOMAINS ignored: ${error instanceof Error ? error.message : String(error)}`, default: fallback, extra: [] }
  }
  cached = { signature, config }
  return config
}

function belongsTo(host: string, domain: string): boolean {
  return host === domain || host.endsWith(`.${domain}`)
}

/** Which configured domain a request host belongs to. The closest (longest) configured domain wins. */
export function matchHost(config: DomainConfig, host: unknown): HostMatch {
  const name = normalizeDomain(host)
  if (name) {
    const candidates = config.default.domain ? [config.default, ...config.extra] : config.extra
    const best = candidates
      .filter(settings => belongsTo(name, settings.domain))
      .sort((a, b) => b.domain.length - a.domain.length)[0]
    if (best)
      return best.isDefault ? { kind: 'default', settings: best } : { kind: 'domain', settings: best }
  }
  return config.strict ? { kind: 'unknown', settings: null } : { kind: 'default', settings: config.default }
}

/** Settings of a configured domain by name; the default domain for null or its own name. */
export function findDomain(config: DomainConfig, domain: string | null | undefined): DomainSettings | null {
  const name = domain ? normalizeDomain(domain) : null
  if (!name || name === config.default.domain)
    return domain && !name ? null : config.default
  return config.extra.find(settings => settings.domain === name) ?? null
}
