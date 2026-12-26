import type { H3Event } from 'h3'
import type { DomainConfig, DomainSettings, HostMatch } from '#shared/utils/domains'
import { getQuery, getRequestHost, getRequestProtocol } from 'h3'
import { findDomain, matchHost, parseDomainConfig } from '#shared/utils/domains'
import { linkKeyRange, makeLinkKey, normalizeDomain, splitLinkKey } from '#shared/utils/link-key'

// Fork: multi-domain short links (NUXT_DOMAINS). See shared/utils/domains.ts and shared/utils/link-key.ts.

export function getDomainConfig(event: H3Event): DomainConfig {
  const config = useRuntimeConfig(event)
  return parseDomainConfig(config.domains, {
    shortLinkOrigin: config.shortLinkOrigin,
    // runtimeConfig.homeURL reads the deprecated NUXT_HOME_URL at runtime.
    home: config.public.homeURL || config.homeURL,
    notFound: config.notFoundRedirect,
    gtmId: config.gtmId,
    bioHome: config.bioHome,
  })
}

/** The configured domain the current request arrived on. */
export function getRequestSite(event: H3Event): HostMatch {
  return matchHost(getDomainConfig(event), getRequestHost(event))
}

/** Storage key for a slug requested on the current host. */
export function requestLinkKey(site: HostMatch, slug: string): string {
  return makeLinkKey(site.kind === 'domain' ? site.settings.domain : null, slug)
}

/** Settings of the domain a stored link belongs to; null when that domain is no longer configured. */
export function getLinkDomain(event: H3Event, key: string): DomainSettings | null {
  return findDomain(getDomainConfig(event), splitLinkKey(key).domain)
}

/** Refuses writes to a domain that is not configured, so a typo can never create an unreachable link. */
export function assertLinkDomainConfigured(event: H3Event, key: string): void {
  const { domain } = splitLinkKey(key)
  if (domain && !getLinkDomain(event, key))
    throw createError({ status: 422, statusText: `The domain "${domain}" is not configured on this instance`, data: { code: 'unknown_domain', domain } })
}

/**
 * Resolves a `domain` request parameter: `undefined` = no filter, `null` = the default domain,
 * otherwise the name of a configured extra domain.
 */
export function resolveDomainParam(event: H3Event, value: string | null | undefined): string | null | undefined {
  if (value === undefined || value === null || value === '')
    return undefined
  const config = getDomainConfig(event)
  const name = normalizeDomain(value)
  const settings = name ? findDomain(config, name) : null
  if (!settings) {
    // Without a configured name, the host the dashboard itself runs on stands for the default domain.
    if (name && !config.default.domain && name === normalizeDomain(getRequestHost(event)))
      return null
    throw createError({ status: 400, statusText: `Unknown domain "${value}"`, data: { code: 'unknown_domain', domain: value } })
  }
  return settings.isDefault ? null : settings.domain
}

/** Range of storage keys for a resolved domain parameter, to filter any slug column. */
export function domainKeyRange(domain: string | null): { from: string, to: string, inside: boolean } {
  return { ...linkKeyRange(domain), inside: domain !== null }
}

function requestOrigin(event: H3Event): string {
  return `${getRequestProtocol(event)}://${getRequestHost(event)}`
}

/** Public origin of a domain's short links. */
export function domainOrigin(event: H3Event, settings: DomainSettings): string {
  return settings.origin || requestOrigin(event)
}

/** Domains for the dashboard: the default first, then the extra ones in configured order. */
export function listDomains(event: H3Event): { domain: string, origin: string, default: boolean }[] {
  const config = getDomainConfig(event)
  const origin = domainOrigin(event, config.default)
  return [
    { domain: config.default.domain || normalizeDomain(new URL(origin).hostname) || '', origin, default: true },
    ...config.extra.map(settings => ({ domain: settings.domain, origin: settings.origin, default: false })),
  ]
}

/** Key of a per-domain document in the settings table (`qr-style`, `qr-style@go.example.org`). */
export function domainSettingKey(base: string, domain: string | null): string {
  return domain ? `${base}@${domain}` : base
}

/**
 * Fork: which domain a per-domain settings request is about (`?domain=`). Null = the default domain.
 */
export function settingsDomain(event: H3Event): string | null {
  const { domain } = getQuery(event)
  return resolveDomainParam(event, typeof domain === 'string' ? domain : undefined) ?? null
}
