import type { Component } from 'vue'
import { Activity, ChartArea, FolderSync, History, KeyRound, LayoutList, Link, MousePointerClick, QrCode, ScanSearch, ShieldCheck, Trash2, Users } from '@lucide/vue'
import { computed } from 'vue'
import { useRoute } from '#imports'

export interface DashboardRouteConfig {
  readonly paths: readonly string[]
  readonly titleKey: string
  readonly icon: Component
}

export const DASHBOARD_ROUTES = {
  links: {
    paths: ['/dashboard/links'],
    titleKey: 'nav.links',
    icon: Link,
  },
  link: {
    paths: ['/dashboard/link'],
    titleKey: 'nav.links',
    icon: Link,
  },
  analysis: {
    paths: ['/dashboard/analysis'],
    titleKey: 'nav.analysis',
    icon: ChartArea,
  },
  realtime: {
    paths: ['/dashboard/realtime'],
    titleKey: 'nav.realtime',
    icon: Activity,
  },
  clicks: {
    paths: ['/dashboard/clicks'],
    titleKey: 'nav.clicks',
    icon: MousePointerClick,
  },
  knownIps: {
    paths: ['/dashboard/known-ips'],
    titleKey: 'nav.known_ips',
    icon: ShieldCheck,
  },
  activity: {
    paths: ['/dashboard/activity'],
    titleKey: 'nav.activity',
    icon: History,
  },
  deleted: {
    paths: ['/dashboard/deleted'],
    titleKey: 'nav.deleted',
    icon: Trash2,
  },
  apiKeys: {
    paths: ['/dashboard/api-keys'],
    titleKey: 'nav.api_keys',
    icon: KeyRound,
  },
  users: {
    paths: ['/dashboard/users'],
    titleKey: 'nav.users',
    icon: Users,
  },
  qrStyle: {
    paths: ['/dashboard/qr-style'],
    titleKey: 'nav.qr_style',
    icon: QrCode,
  },
  bio: {
    paths: ['/dashboard/bio'],
    titleKey: 'nav.bio',
    icon: LayoutList,
  },
  check: {
    paths: ['/dashboard/check'],
    titleKey: 'nav.check',
    icon: ScanSearch,
  },
  migrate: {
    paths: ['/dashboard/migrate'],
    titleKey: 'nav.migrate',
    icon: FolderSync,
  },
} as const satisfies Record<string, DashboardRouteConfig>

export type DashboardRouteName = keyof typeof DASHBOARD_ROUTES

export function useDashboardRoute() {
  const route = useRoute()

  const currentPage = computed<DashboardRouteName | ''>(() => {
    for (const [page, config] of Object.entries(DASHBOARD_ROUTES)) {
      if ((config.paths as readonly string[]).includes(route.path))
        return page as DashboardRouteName
    }
    return ''
  })

  const pageTitle = computed(() => {
    const page = currentPage.value
    return page ? DASHBOARD_ROUTES[page].titleKey : 'dashboard.title'
  })

  const isActive = (page: DashboardRouteName) => {
    return currentPage.value === page
  }

  return { currentPage, pageTitle, isActive }
}
