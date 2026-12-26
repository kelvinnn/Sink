import type { DashboardLink, DashboardLinkFormData } from '@/types/dashboard-links'
import { isMaskedLinkPassword } from '#shared/utils/link-password'
// Relative on purpose: unit tests load this file without the `#shared` alias.
import { makeLinkKey, splitLinkKey } from '../../shared/utils/link-key'
import { date2unix, unix2date } from './time'

export type LinkUrlValidationError
  = | { kind: 'required' }
    | { kind: 'invalid' }
    | { kind: 'too_long', length: number }

export function getLinkUrlValidationError(
  value: unknown,
  maxUrlLength: number,
  optional = false,
): LinkUrlValidationError | undefined {
  if (typeof value !== 'string')
    return { kind: 'invalid' }

  const url = value.trim()
  if (!url)
    return optional ? undefined : { kind: 'required' }
  if (url.length > maxUrlLength)
    return { kind: 'too_long', length: url.length }

  return URL.canParse(url) ? undefined : { kind: 'invalid' }
}

export function createLinkFormInitialValues(link: Partial<DashboardLink>): DashboardLinkFormData {
  // Fork: the slug field holds only the path; the domain is kept beside it.
  const { domain, path } = splitLinkKey(link.slug ?? '')
  return {
    url: link.url ?? '',
    slug: path,
    domain: domain ?? undefined,
    comment: link.comment ?? '',
    tags: link.tags ?? [],
    expiration: link.expiration ? unix2date(link.expiration) : undefined,
    google: link.google ?? '',
    apple: link.apple ?? '',
    title: link.title ?? '',
    description: link.description ?? '',
    image: link.image ?? '',
    cloaking: link.cloaking ?? false,
    redirectWithQuery: link.redirectWithQuery ?? false,
    proxy: link.proxy ?? false,
    password: link.password ?? '',
    unsafe: link.unsafe ?? false,
    geo: link.geo ? Object.entries(link.geo).map(([country, url]) => ({ country, url })) : [],
  }
}

export function normalizeLinkFormSubmitPayload(value: DashboardLinkFormData, isEdit: boolean) {
  const geo: Record<string, string> = {}
  value.geo?.forEach((route) => {
    const country = route.country.trim().toUpperCase()
    const url = route.url.trim()
    if (country && url)
      geo[country] = url
  })

  let password: string | undefined = value.password
  if (isMaskedLinkPassword(password) || (!isEdit && password === ''))
    password = undefined

  return {
    url: value.url,
    // Fork: an existing link is identified by its full name; a new one sends the domain apart.
    slug: isEdit ? makeLinkKey(value.domain, value.slug) : value.slug,
    domain: isEdit ? undefined : value.domain || undefined,
    comment: value.comment || undefined,
    tags: value.tags,
    expiration: value.expiration ? date2unix(value.expiration, 'end') : undefined,
    google: value.google || undefined,
    apple: value.apple || undefined,
    title: value.title || undefined,
    description: value.description || undefined,
    image: value.image || undefined,
    // Exclusivity is enforced by the visible switches; a hidden stored proxy must not rewrite cloaking.
    cloaking: value.cloaking,
    redirectWithQuery: value.redirectWithQuery,
    proxy: value.proxy,
    password,
    unsafe: isEdit ? value.unsafe : value.unsafe || undefined,
    geo: Object.keys(geo).length > 0 ? geo : undefined,
  }
}
