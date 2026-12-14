<script setup lang="ts">
interface NavItem {
  title: string
  url: string
  icon: Component
  isActive: boolean
}

const { title } = useAppConfig()
const { isActive } = useDashboardRoute()
const { isAdmin } = useDashboardSession() // Fork: admin-only pages are hidden from other roles

const platformItems = computed<NavItem[]>(() => [
  {
    title: 'nav.links',
    url: '/dashboard/links',
    icon: DASHBOARD_ROUTES.links.icon,
    isActive: isActive('links'),
  },
  {
    title: 'nav.analysis',
    url: '/dashboard/analysis',
    icon: DASHBOARD_ROUTES.analysis.icon,
    isActive: isActive('analysis'),
  },
  {
    title: 'nav.realtime',
    url: '/dashboard/realtime',
    icon: DASHBOARD_ROUTES.realtime.icon,
    isActive: isActive('realtime'),
  },
  {
    title: 'nav.clicks',
    url: '/dashboard/clicks',
    icon: DASHBOARD_ROUTES.clicks.icon,
    isActive: isActive('clicks'),
  },
  {
    title: 'nav.deleted',
    url: '/dashboard/deleted',
    icon: DASHBOARD_ROUTES.deleted.icon,
    isActive: isActive('deleted'),
  },
  {
    title: 'nav.check',
    url: '/dashboard/check',
    icon: DASHBOARD_ROUTES.check.icon,
    isActive: isActive('check'),
  },
])

const settingsItems = computed<NavItem[]>(() => [
  // Fork: everyone manages their own API keys; the rest of Settings is admin-only.
  {
    title: 'nav.api_keys',
    url: '/dashboard/api-keys',
    icon: DASHBOARD_ROUTES.apiKeys.icon,
    isActive: isActive('apiKeys'),
  },
  ...(isAdmin.value
    ? [
        {
          title: 'nav.activity',
          url: '/dashboard/activity',
          icon: DASHBOARD_ROUTES.activity.icon,
          isActive: isActive('activity'),
        },
        {
          title: 'nav.users',
          url: '/dashboard/users',
          icon: DASHBOARD_ROUTES.users.icon,
          isActive: isActive('users'),
        },
        {
          title: 'nav.known_ips',
          url: '/dashboard/known-ips',
          icon: DASHBOARD_ROUTES.knownIps.icon,
          isActive: isActive('knownIps'),
        },
        {
          title: 'nav.qr_style',
          url: '/dashboard/qr-style',
          icon: DASHBOARD_ROUTES.qrStyle.icon,
          isActive: isActive('qrStyle'),
        },
        {
          title: 'nav.bio',
          url: '/dashboard/bio',
          icon: DASHBOARD_ROUTES.bio.icon,
          isActive: isActive('bio'),
        },
        {
          title: 'nav.migrate',
          url: '/dashboard/migrate',
          icon: DASHBOARD_ROUTES.migrate.icon,
          isActive: isActive('migrate'),
        },
      ]
    : []),
])
</script>

<template>
  <Sidebar collapsible="icon" variant="inset">
    <SidebarHeader>
      <SidebarMenu>
        <SidebarMenuItem>
          <SidebarMenuButton size="lg" as-child>
            <NuxtLink
              to="/" :title="title"
            >
              <div
                class="
                  flex aspect-square size-8 items-center justify-center
                  rounded-full
                "
              >
                <img
                  src="/sink.png"
                  alt=""
                  width="32"
                  height="32"
                  class="size-8 rounded-full"
                >
              </div>
              <div class="grid flex-1 text-left text-sm/tight">
                <span class="truncate font-medium">{{ title }}</span>
                <span class="truncate text-xs">{{ $t('sidebar.subtitle') }}</span>
              </div>
            </NuxtLink>
          </SidebarMenuButton>
        </SidebarMenuItem>
      </SidebarMenu>
    </SidebarHeader>
    <SidebarContent>
      <DashboardSidebarNavMain :platform-items="platformItems" :settings-items="settingsItems" />
      <DashboardSidebarNavSecondary class="mt-auto" />
    </SidebarContent>
    <SidebarFooter>
      <DashboardSidebarNavUser />
    </SidebarFooter>
  </Sidebar>
</template>
