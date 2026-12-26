import { describe, expect, it } from 'vitest'
import {
  isSameDashboardQuery,
  parseAnalysisQuery,
  parseDashboardSlug,
  parseLinksQuery,
  parseRealtimeQuery,
  serializeAnalysisQuery,
  serializeLinksQuery,
  serializeRealtimeQuery,
  toSlugFilters,
  updateSlugFilters,
} from '../../app/utils/dashboard-query'

describe('analysis dashboard query', () => {
  it('omits default values when serializing', () => {
    expect(serializeAnalysisQuery({
      datePreset: 'last-7d',
      slugs: [],
      view: 'trend',
      metric: 'visits',
    })).toEqual({})
  })

  it('gives a valid custom range precedence over a preset', () => {
    expect(parseAnalysisQuery({ range: 'today', from: '100', to: '200' })).toEqual({
      datePreset: null,
      dateRange: [100, 200],
      slugs: [],
      view: 'trend',
      metric: 'visits',
    })
    expect(serializeAnalysisQuery({
      datePreset: null,
      dateRange: [100, 200],
      slugs: [],
      view: 'trend',
      metric: 'visits',
    })).toEqual({ from: '100', to: '200' })
  })

  it('serializes a preset without a stale custom range', () => {
    expect(serializeAnalysisQuery({
      datePreset: 'today',
      dateRange: [100, 200],
      slugs: [],
      view: 'trend',
      metric: 'visits',
    })).toEqual({ range: 'today' })
  })

  it('supports modern range, slugs, view, and metric fields', () => {
    expect(parseAnalysisQuery({
      range: 'last-30d',
      slugs: 'beta, alpha',
      view: 'heatmap',
      metric: 'visitors',
    })).toEqual({
      datePreset: 'last-30d',
      dateRange: undefined,
      slugs: ['alpha', 'beta'],
      view: 'heatmap',
      metric: 'visitors',
    })
    expect(serializeAnalysisQuery({
      datePreset: 'last-30d',
      slugs: ['beta', 'alpha'],
      view: 'heatmap',
      metric: 'visitors',
    })).toEqual({
      range: 'last-30d',
      slugs: ['alpha', 'beta'],
      view: 'heatmap',
      metric: 'visitors',
    })
  })

  it('ignores legacy preset, time, and filters fields', () => {
    expect(parseAnalysisQuery({
      preset: 'today',
      time: JSON.stringify({ startAt: 10, endAt: 20 }),
      filters: JSON.stringify({ slug: 'beta, alpha' }),
    })).toEqual({
      datePreset: 'last-7d',
      dateRange: undefined,
      slugs: [],
      view: 'trend',
      metric: 'visits',
    })
  })

  it('normalizes invalid modern enums, times, and slugs to defaults', () => {
    expect(parseAnalysisQuery({
      range: 'tomorrow',
      from: '-1',
      to: 'not-a-time',
      slugs: 'valid, not valid, /bad',
      view: 'table',
      metric: 'clicks',
    })).toEqual({
      datePreset: 'last-7d',
      dateRange: undefined,
      slugs: ['valid'],
      view: 'trend',
      metric: 'visits',
    })
  })

  it('deduplicates and sorts slugs and preserves array query serialization', () => {
    const state = parseAnalysisQuery({ slugs: ['zeta,alpha', 'beta', 'alpha', null] })
    expect(state.slugs).toEqual(['alpha', 'beta', 'zeta'])
    expect(serializeAnalysisQuery(state)).toEqual({
      slugs: ['alpha', 'beta', 'zeta'],
    })
  })

  it('disallows slugs for detail query state and serialization', () => {
    const state = parseAnalysisQuery({
      slugs: ['beta', 'alpha'],
    }, false)
    expect(state.slugs).toEqual([])

    state.slugs = ['alpha']
    expect(serializeAnalysisQuery(state, { slug: 'detail', allowSlugs: false })).toEqual({ slug: 'detail' })
  })
})

describe('realtime dashboard query', () => {
  it('supports modern window and slugs and serializes only non-default values', () => {
    expect(parseRealtimeQuery({ window: 'last-10m', slugs: 'zeta, alpha' })).toEqual({
      window: 'last-10m',
      slugs: ['alpha', 'zeta'],
    })
    expect(serializeRealtimeQuery({ window: 'last-1h', slugs: [] })).toEqual({})
    expect(serializeRealtimeQuery({ window: 'last-10m', slugs: ['zeta', 'alpha', 'zeta'] })).toEqual({
      window: 'last-10m',
      slugs: ['alpha', 'zeta'],
    })
  })

  it('ignores legacy time and filters fields', () => {
    expect(parseRealtimeQuery({
      time: 'last-10m',
      filters: JSON.stringify({ slug: 'beta, alpha' }),
    })).toEqual({ window: 'last-1h', slugs: [] })
  })

  it('normalizes invalid modern windows and slugs', () => {
    expect(parseRealtimeQuery({
      window: 'forever',
      slugs: ['valid', 'not valid', '/bad'],
    })).toEqual({ window: 'last-1h', slugs: ['valid'] })
  })
})

describe('links dashboard query', () => {
  it('normalizes invalid values and omits defaults', () => {
    expect(parseLinksQuery({ status: 'disabled', sort: 'popular', tag: '   ' })).toEqual({
      status: 'active',
      sort: 'newest',
      tag: undefined,
    })
    expect(serializeLinksQuery({ status: 'active', sort: 'newest' })).toEqual({})
  })

  it('normalizes and serializes non-default values', () => {
    const state = parseLinksQuery({ status: 'expired', sort: 'az', tag: '  Product  ' })
    expect(state).toEqual({ status: 'expired', sort: 'az', tag: 'product' })
    expect(serializeLinksQuery(state)).toEqual({ status: 'expired', sort: 'az', tag: 'product' })
  })
})

describe('full link names', () => {
  it('accepts a link on another domain as a detail slug', () => {
    expect(parseDashboardSlug('@go.example.org/sale')).toBe('@go.example.org/sale')
    expect(parseDashboardSlug('docs/menu.pdf')).toBe('docs/menu.pdf')
    expect(parseDashboardSlug('@go.example.org/')).toBeUndefined()
    expect(parseDashboardSlug('@/sale')).toBeUndefined()
  })

  it('keeps full names in analysis and realtime slug filters', () => {
    const slugs = ['@go.example.org/sale', 'sale']

    expect(parseAnalysisQuery({ slugs }).slugs).toEqual(slugs)
    expect(parseRealtimeQuery({ slugs: slugs.join(',') }).slugs).toEqual(slugs)
    expect(serializeRealtimeQuery({ window: 'last-1h', slugs })).toEqual({ slugs })
  })
})

describe('links domain filter', () => {
  const domains = ['example.com', 'go.example.org']

  it('keeps a configured domain, the default one included', () => {
    expect(parseLinksQuery({ domain: 'GO.example.org' }, domains).domain).toBe('go.example.org')
    expect(parseLinksQuery({ domain: 'example.com' }, domains).domain).toBe('example.com')
    expect(serializeLinksQuery({ status: 'active', sort: 'newest', domain: 'go.example.org' }))
      .toEqual({ domain: 'go.example.org' })
  })

  it('ignores a domain that is not configured', () => {
    expect(parseLinksQuery({ domain: 'other.example.net' }, domains).domain).toBeUndefined()
    expect(parseLinksQuery({ domain: 'go.example.org' }).domain).toBeUndefined()
  })
})

describe('dashboard query comparison', () => {
  it('ignores key order and value order', () => {
    expect(isSameDashboardQuery(
      { view: 'heatmap', slugs: ['zeta', 'alpha'] },
      { slugs: ['alpha', 'zeta'], view: 'heatmap' },
    )).toBe(true)
  })

  it('still detects different query values', () => {
    expect(isSameDashboardQuery({ slugs: ['alpha'] }, { slugs: ['beta'] })).toBe(false)
  })

  it('detects valueless and partially valueless query fields', () => {
    expect(isSameDashboardQuery({ unknown: null }, {})).toBe(false)
    expect(isSameDashboardQuery({ slugs: ['alpha', null] }, { slugs: ['alpha'] })).toBe(false)
  })
})

// Fork: the domain filter of the Analysis and Realtime pages.
describe('stats domain filter', () => {
  const domains = ['links.example.com', 'go.example.org']

  it('keeps a configured domain in the analysis query and drops any other', () => {
    expect(parseAnalysisQuery({ domain: 'GO.example.org' }, true, domains).domain).toBe('go.example.org')
    expect(parseAnalysisQuery({ domain: 'other.example.net' }, true, domains).domain).toBeUndefined()
    expect(parseAnalysisQuery({ domain: 'go.example.org' }).domain).toBeUndefined()
    expect(serializeAnalysisQuery({ datePreset: 'last-7d', slugs: [], domain: 'go.example.org', view: 'trend', metric: 'visits' }))
      .toEqual({ domain: 'go.example.org' })
  })

  it('has no domain on the link detail page', () => {
    expect(parseAnalysisQuery({ domain: 'go.example.org' }, false, domains).domain).toBeUndefined()
    expect(serializeAnalysisQuery(
      { datePreset: 'last-7d', slugs: [], domain: 'go.example.org', view: 'trend', metric: 'visits' },
      { slug: 'detail', allowSlugs: false },
    )).toEqual({ slug: 'detail' })
  })

  it('keeps a configured domain in the realtime query', () => {
    expect(parseRealtimeQuery({ domain: 'go.example.org', slugs: '@go.example.org/sale' }, domains))
      .toEqual({ window: 'last-1h', slugs: ['@go.example.org/sale'], domain: 'go.example.org' })
    expect(parseRealtimeQuery({ domain: 'go.example.org' }).domain).toBeUndefined()
    expect(serializeRealtimeQuery({ window: 'last-1h', slugs: [], domain: 'go.example.org' })).toEqual({ domain: 'go.example.org' })
  })

  it('builds the filters sent to the stats API', () => {
    expect(toSlugFilters(['b', 'a,b'])).toEqual({ slug: 'b,a' })
    expect(toSlugFilters([], 'go.example.org')).toEqual({ domain: 'go.example.org' })
    expect(toSlugFilters('a', 'go.example.org')).toEqual({ slug: 'a', domain: 'go.example.org' })
  })

  it('keeps the domain when links change and drops the links when the domain changes', () => {
    const start = { slug: 'a', domain: 'go.example.org' }
    expect(updateSlugFilters(start, 'slug', 'a,b')).toEqual({ slug: 'a,b', domain: 'go.example.org' })
    expect(updateSlugFilters(start, 'slug', '')).toEqual({ domain: 'go.example.org' })
    expect(updateSlugFilters(start, 'domain', 'links.example.com')).toEqual({ domain: 'links.example.com' })
    expect(updateSlugFilters(start, 'domain', '')).toEqual({})
  })

  it('returns the same object when nothing changed', () => {
    const start = { slug: 'a', domain: 'go.example.org' }
    expect(updateSlugFilters(start, 'slug', 'a')).toBe(start)
    expect(updateSlugFilters(start, 'domain', 'go.example.org')).toBe(start)
    expect(updateSlugFilters(start, 'country', 'SG')).toBe(start)
    const empty = {}
    expect(updateSlugFilters(empty, 'domain', '')).toBe(empty)
  })
})
