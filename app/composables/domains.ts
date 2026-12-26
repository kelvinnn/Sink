import type { DashboardDomain } from './session'
import { makeLinkKey, splitLinkKey } from '#shared/utils/link-key'

// Fork: several short-link domains on one instance, each with its own links.
//
// A link's `slug` is its full name: the plain slug on the default domain, `@<domain>/<slug>` on
// any other. Always send that full name back to the API; use the helpers here to show it.

export interface LinkAddress {
  /** Hostname of the link's domain. */
  domain: string
  /** False when the link belongs to a domain that is no longer configured. */
  known: boolean
  isDefault: boolean
  /** The slug as it appears in the short link's path. */
  path: string
  /** Full short link, for opening, copying and QR codes. */
  url: string
  /** `host/slug`, for display. */
  label: string
}

export function useDomains() {
  const { session } = useDashboardSession()
  const { origin: fallbackOrigin, host: fallbackHost } = useShortLinkBase()

  /** Configured domains, the default one first. Always at least one entry. */
  const domains = computed<DashboardDomain[]>(() => session.value?.domains?.length
    ? session.value.domains
    : [{ domain: fallbackHost.value.replace(/:\d+$/, ''), origin: fallbackOrigin.value, default: true }])
  /** True when more than one domain is configured; hide domain controls otherwise. */
  const multi = computed(() => domains.value.length > 1)
  const defaultDomain = computed(() => domains.value.find(item => item.default) ?? domains.value[0]!)

  function findDomain(name: string | null | undefined): DashboardDomain | undefined {
    return name ? domains.value.find(item => item.domain === name.toLowerCase()) : defaultDomain.value
  }

  function hostOf(domain: DashboardDomain): string {
    try {
      return new URL(domain.origin).host
    }
    catch {
      return domain.domain
    }
  }

  /** Where a link lives, from its full name (`slug` as the API returns it). */
  function linkAddress(slug: string): LinkAddress {
    const { domain: name, path } = splitLinkKey(slug)
    const domain = findDomain(name)
    if (!domain)
      return { domain: name!, known: false, isDefault: false, path, url: `https://${name}/${path}`, label: `${name}/${path}` }
    return { domain: domain.domain, known: true, isDefault: domain.default, path, url: `${domain.origin}/${path}`, label: `${hostOf(domain)}/${path}` }
  }

  /** Full name of a link from a domain name and the slug typed by the user. */
  function linkSlug(domainName: string | null | undefined, path: string): string {
    const domain = findDomain(domainName)
    return makeLinkKey(domain && !domain.default ? domain.domain : null, path)
  }

  /** Name of the domain a full link name belongs to. */
  function linkDomain(slug: string): string {
    return splitLinkKey(slug).domain ?? defaultDomain.value.domain
  }

  /** Value for a `domain` query parameter: nothing for the default domain, so single-domain requests stay unchanged. */
  function domainParam(domainName: string | null | undefined): string | undefined {
    const domain = findDomain(domainName)
    return domain && !domain.default ? domain.domain : undefined
  }

  return { domains, multi, defaultDomain, findDomain, linkAddress, linkSlug, linkDomain, domainParam }
}
