// Fork: multi-domain short links.
//
// A link is stored under one string, its key. On the default domain the key is the slug itself,
// exactly as before. On any other configured domain it is `@<domain>/<slug>`, for example
// `@go.example.org/sale`. A request path can never contain `@` (the slug pattern forbids it), so
// a link on one domain cannot be reached, created or overwritten through another.

export const LINK_KEY_PREFIX = '@'

/** Hostname as used in keys and settings: lowercase letters, digits, hyphens and dots, no port. */
export const DOMAIN_PATTERN = /^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)*$/

export interface LinkKeyParts {
  /** Null on the default domain. */
  domain: string | null
  /** The slug as it appears in the short link's path. */
  path: string
}

/** Lowercases a host and drops a port, a trailing dot and surrounding whitespace. Null when it is not a hostname. */
export function normalizeDomain(value: unknown): string | null {
  if (typeof value !== 'string')
    return null
  const host = value.trim().toLowerCase().replace(/:\d+$/, '').replace(/\.$/, '')
  return host.length <= 253 && DOMAIN_PATTERN.test(host) ? host : null
}

export function splitLinkKey(key: string): LinkKeyParts {
  if (key.startsWith(LINK_KEY_PREFIX)) {
    const slash = key.indexOf('/')
    if (slash > 1 && slash < key.length - 1)
      return { domain: key.slice(1, slash).toLowerCase(), path: key.slice(slash + 1) }
  }
  return { domain: null, path: key }
}

export function makeLinkKey(domain: string | null | undefined, path: string): string {
  return domain ? `${LINK_KEY_PREFIX}${domain.toLowerCase()}/${path}` : path
}

/** The slug shown in a short link (`sale` for both `sale` and `@go.example.org/sale`). */
export function linkKeyPath(key: string): string {
  return splitLinkKey(key).path
}

/**
 * Half-open key range `[from, to)` holding every link of a domain, for range conditions on the
 * slug column. `null` asks for the range of all non-default domains (`@…`); the default domain is
 * everything outside it.
 */
export function linkKeyRange(domain: string | null): { from: string, to: string } {
  // '0' follows '/' and 'A' follows '@' in code point order.
  return domain ? { from: `${LINK_KEY_PREFIX}${domain.toLowerCase()}/`, to: `${LINK_KEY_PREFIX}${domain.toLowerCase()}0` } : { from: LINK_KEY_PREFIX, to: 'A' }
}

/** Builds the pattern for stored and submitted slugs: the slug pattern with an optional `@<domain>/` in front. */
export function linkKeyRegex(slugRegex: RegExp): RegExp {
  const slug = slugRegex.source.replace(/^\^/, '').replace(/\$$/, '')
  return new RegExp(`^(?:@[a-z0-9](?:[a-z0-9.-]*[a-z0-9])?/)?(?:${slug})$`, slugRegex.flags)
}
