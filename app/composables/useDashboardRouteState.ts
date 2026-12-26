import type { DashboardSlugFilters } from '@/utils/dashboard-query'
import { watch } from 'vue'
import {
  isSameDashboardQuery,
  parseAnalysisQuery,
  parseDashboardSlug,
  parseLinksQuery,
  parseRealtimeQuery,
  serializeAnalysisQuery,
  serializeLinksQuery,
  serializeRealtimeQuery,
} from '@/utils/dashboard-query'

function filterSlugs(filters: DashboardSlugFilters): string[] {
  return filters.slug?.split(',').map(slug => slug.trim()).filter(Boolean) ?? []
}

export function useDashboardAnalysisRouteState(options: { detail?: boolean } = {}) {
  const route = useRoute()
  const router = useRouter()
  const store = useDashboardAnalysisStore()
  const { domains, multi } = useDomains()
  const routePath = options.detail ? '/dashboard/link' : '/dashboard/analysis'
  let applyingRoute = false

  function currentQuery() {
    return serializeAnalysisQuery({
      datePreset: store.datePreset,
      dateRange: [store.dateRange.startAt, store.dateRange.endAt],
      slugs: filterSlugs(store.filters),
      domain: store.filters.domain,
      view: store.viewMode,
      metric: store.heatmapMetric,
    }, {
      slug: options.detail ? parseDashboardSlug(route.query.slug) : undefined,
      allowSlugs: !options.detail,
    })
  }

  watch(
    () => [route.path, route.query] as const,
    ([path, query]) => {
      if (path !== routePath)
        return

      applyingRoute = true
      // Fork: with one domain there is no domain filter, so `?domain=` is dropped.
      store.applyRouteState(parseAnalysisQuery(query, !options.detail, multi.value ? domains.value.map(item => item.domain) : []))
      applyingRoute = false

      const canonicalQuery = currentQuery()
      if (!isSameDashboardQuery(query, canonicalQuery))
        void router.replace({ path: routePath, query: canonicalQuery, hash: route.hash })
    },
    { deep: true, immediate: true, flush: 'sync' },
  )

  watch(
    [
      () => store.datePreset,
      () => store.dateRange,
      () => store.filters,
      () => store.viewMode,
      () => store.heatmapMetric,
    ],
    () => {
      if (applyingRoute || route.path !== routePath)
        return

      const query = currentQuery()
      if (!isSameDashboardQuery(route.query, query))
        void router.replace({ path: routePath, query, hash: route.hash })
    },
    { deep: true, flush: 'pre' },
  )
}

export function useDashboardRealtimeRouteState() {
  const route = useRoute()
  const router = useRouter()
  const store = useDashboardRealtimeStore()
  const { domains, multi } = useDomains()
  const routePath = '/dashboard/realtime'
  let applyingRoute = false

  function currentQuery() {
    return serializeRealtimeQuery({
      window: store.timeName,
      slugs: filterSlugs(store.filters),
      domain: store.filters.domain,
    })
  }

  watch(
    () => [route.path, route.query] as const,
    ([path, query]) => {
      if (path !== routePath)
        return

      applyingRoute = true
      store.applyRouteState(parseRealtimeQuery(query, multi.value ? domains.value.map(item => item.domain) : []))
      applyingRoute = false

      const canonicalQuery = currentQuery()
      if (!isSameDashboardQuery(query, canonicalQuery))
        void router.replace({ path: routePath, query: canonicalQuery, hash: route.hash })
    },
    { deep: true, immediate: true, flush: 'sync' },
  )

  watch(
    [() => store.timeName, () => store.filters],
    () => {
      if (applyingRoute || route.path !== routePath)
        return

      const query = currentQuery()
      if (!isSameDashboardQuery(route.query, query))
        void router.replace({ path: routePath, query, hash: route.hash })
    },
    { deep: true, flush: 'pre' },
  )
}

export function useDashboardLinksRouteState() {
  const route = useRoute()
  const router = useRouter()
  const store = useDashboardLinksStore()
  const { domains, multi } = useDomains()
  const routePath = '/dashboard/links'
  let applyingRoute = false

  function currentQuery() {
    return serializeLinksQuery({
      status: store.status,
      sort: store.sortBy,
      tag: store.tag,
      domain: store.domain,
    })
  }

  watch(
    () => [route.path, route.query] as const,
    ([path, query]) => {
      if (path !== routePath)
        return

      applyingRoute = true
      // Fork: with one domain there is no domain filter, so `?domain=` is dropped.
      store.applyRouteState(parseLinksQuery(query, multi.value ? domains.value.map(item => item.domain) : []))
      applyingRoute = false

      const canonicalQuery = currentQuery()
      if (!isSameDashboardQuery(query, canonicalQuery))
        void router.replace({ path: routePath, query: canonicalQuery, hash: route.hash })
    },
    { deep: true, immediate: true, flush: 'sync' },
  )

  watch(
    [() => store.status, () => store.sortBy, () => store.tag, () => store.domain],
    () => {
      if (applyingRoute || route.path !== routePath)
        return

      const query = currentQuery()
      if (!isSameDashboardQuery(route.query, query))
        void router.replace({ path: routePath, query, hash: route.hash })
    },
    { flush: 'pre' },
  )
}
