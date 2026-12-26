import type { SQL } from 'drizzle-orm'
import type { H3Event } from 'h3'
import type { ClickDimension, ClickFilter } from '#shared/schemas/click'
import { and, eq, gte, isNotNull, lt, lte, or, sql } from 'drizzle-orm'
import { drizzle } from 'drizzle-orm/d1'
import { clicks } from '../database/schema'

// Fork: shared WHERE / GROUP BY building for the click log API.

export function useClickDb(event: H3Event) {
  return drizzle(event.context.cloudflare.env.DB)
}

const EQUALITY_FILTERS = [
  'slug',
  'asOrg',
  'networkType',
  'country',
  'city',
  'postalCode',
  'deviceType',
  'os',
  'browser',
  'inApp',
  'source',
  'trigger',
  'refererHost',
  'served',
  'visitorId',
  'knownIpLabel',
  'language',
  'host',
] as const

function escapeLike(value: string) {
  return value.replace(/[\\%_]/g, char => `\\${char}`)
}

/** Non-admins may not filter or group by IP or visitor id. */
export function assertClickAccess(event: H3Event, filter: ClickFilter, dimension?: ClickDimension): boolean {
  const admin = isAdmin(event)
  if (!admin && (filter.ip || filter.visitorId || dimension === 'ip' || dimension === 'visitorId'))
    throw createError({ status: 403, statusText: 'IP and visitor details require the admin role' })
  return admin
}

/** Removes personal identifiers from a click row for non-admin roles. */
export function redactClick<T extends Record<string, unknown>>(row: T): T {
  return { ...row, ip: null, ipV4: null, ipV6: null, visitorId: row.visitorId ? 'hidden' : null, latitude: null, longitude: null }
}

/**
 * Resolves the `domain` filter against the configured domains. Clicks carry their link's key in
 * `slug`, so a domain is a key range (see shared/utils/link-key.ts).
 */
export function clickDomainScope(event: H3Event, filter: Pick<ClickFilter, 'domain'>): { domain?: string | null } {
  const domain = resolveDomainParam(event, filter.domain)
  return domain === undefined ? {} : { domain }
}

export function clickConditions(filter: ClickFilter, overrides: Partial<Pick<ClickFilter, 'bots' | 'known'>> & { searchIp?: boolean, domain?: string | null } = {}): SQL | undefined {
  const conditions: (SQL | undefined)[] = []
  if (overrides.domain !== undefined) {
    const { from, to, inside } = domainKeyRange(overrides.domain)
    conditions.push(inside ? and(gte(clicks.slug, from), lt(clicks.slug, to)) : or(lt(clicks.slug, from), gte(clicks.slug, to)))
  }
  else if (filter.domain !== undefined) {
    // A domain filter must be resolved by the caller; never silently ignore it.
    throw createError({ status: 500, statusText: 'Unresolved domain filter' })
  }
  if (filter.startAt !== undefined)
    conditions.push(gte(clicks.ts, filter.startAt * 1000))
  if (filter.endAt !== undefined)
    conditions.push(lte(clicks.ts, filter.endAt * 1000 + 999))

  for (const key of EQUALITY_FILTERS) {
    const value = filter[key]
    if (value === undefined)
      continue
    conditions.push(value === '(none)' ? sql`${clicks[key]} is null` : eq(clicks[key], value))
  }
  if (filter.tag)
    conditions.push(sql`(',' || coalesce(${clicks.tags}, '') || ',') like ${`%,${escapeLike(filter.tag)},%`} escape '\\'`)
  if (filter.botReason) {
    conditions.push(filter.botReason === '(none)'
      ? sql`${clicks.botReason} is null`
      : or(eq(clicks.botReason, filter.botReason), sql`(',' || coalesce(${clicks.botReason}, '') || ',') like ${`%,${escapeLike(filter.botReason)},%`} escape '\\'`))
  }
  if (filter.ip) {
    conditions.push(filter.ip.endsWith('*')
      ? sql`${clicks.ip} like ${`${escapeLike(filter.ip.slice(0, -1))}%`} escape '\\'`
      : eq(clicks.ip, filter.ip))
  }
  if (filter.q) {
    const pattern = `%${escapeLike(filter.q)}%`
    conditions.push(or(
      overrides.searchIp === false ? undefined : sql`${clicks.ip} like ${pattern} escape '\\'`,
      sql`${clicks.ua} like ${pattern} escape '\\'`,
      sql`${clicks.referer} like ${pattern} escape '\\'`,
      sql`${clicks.asOrg} like ${pattern} escape '\\'`,
      sql`${clicks.slug} like ${pattern} escape '\\'`,
      sql`${clicks.query} like ${pattern} escape '\\'`,
    ))
  }

  const bots = overrides.bots ?? filter.bots
  if (bots === 'exclude')
    conditions.push(eq(clicks.isBot, false))
  else if (bots === 'only')
    conditions.push(eq(clicks.isBot, true))

  const known = overrides.known ?? filter.known
  if (known === 'exclude')
    conditions.push(eq(clicks.knownIpExclude, false))
  else if (known === 'only')
    conditions.push(isNotNull(clicks.knownIpId))

  return and(...conditions.filter(Boolean))
}

/** SQL expression for a breakdown dimension. Time buckets use the client's UTC offset. */
export function dimensionExpression(dimension: ClickDimension, tzOffset: number, defaultDomain = ''): SQL {
  const local = sql`(${clicks.ts} / 1000 + ${tzOffset * 60})`
  switch (dimension) {
    case 'hour':
      return sql`cast(strftime('%H', ${local}, 'unixepoch') as integer)`
    case 'weekday':
      return sql`cast(strftime('%w', ${local}, 'unixepoch') as integer)`
    case 'day':
      return sql`strftime('%Y-%m-%d', ${local}, 'unixepoch')`
    case 'tags':
      return sql`coalesce(${clicks.tags}, '')`
    case 'ip':
      return sql`${clicks.ip}`
    case 'domain':
      // The domain is the `@<domain>/` part of the link key; plain slugs are the default domain.
      return sql`case when substr(${clicks.slug}, 1, 1) = '@' and instr(${clicks.slug}, '/') > 2 then substr(${clicks.slug}, 2, instr(${clicks.slug}, '/') - 2) else ${defaultDomain} end`
    default:
      return sql`${clicks[dimension]}`
  }
}

export const CLICK_CSV_COLUMNS = [
  'id',
  'ts',
  'slug',
  'tags',
  'destination',
  'served',
  'ip',
  'asn',
  'asOrg',
  'networkType',
  'country',
  'region',
  'city',
  'postalCode',
  'latitude',
  'longitude',
  'timezone',
  'colo',
  'deviceType',
  'deviceVendor',
  'deviceModel',
  'os',
  'osVersion',
  'browser',
  'browserVersion',
  'inApp',
  'language',
  'referer',
  'refererHost',
  'query',
  'source',
  'trigger',
  'visitorId',
  'newVisitor',
  'isBot',
  'botReason',
  'knownIpLabel',
  'knownIpExclude',
  'host',
  'ua',
] as const

export function toCsvValue(value: unknown): string {
  if (value === null || value === undefined)
    return ''
  if (typeof value === 'number')
    return String(value)
  const text = typeof value === 'boolean' ? (value ? 'true' : 'false') : String(value)
  // Neutralise spreadsheet formula injection and quote when needed.
  const safe = /^[=+\-@\t\r]/.test(text) ? `'${text}` : text
  return /[",\n\r]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe
}
