<script setup lang="ts">
import type { BioPage } from '#shared/schemas/settings'

definePageMeta({
  layout: 'dashboard',
})

// Fork: admin page for the links page ("link in bio"), one per short-link domain.
interface BioState { page: BioPage, configured: boolean, updatedAt: number | null, updatedBy: string | null, home: boolean }

const state = ref<BioState | null>(null)
const { multi, domainParam } = useDomains()
const domain = shallowRef<string>()
// Undefined for the default domain, so single-domain requests stay unchanged.
const domainName = computed(() => domainParam(domain.value))
const timeFormat = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' })

async function load() {
  const requested = domainName.value
  const result = await useAPI<BioState>('/api/settings/bio', { query: requested ? { domain: requested } : undefined })
  // Ignore an answer that arrives after another domain was chosen.
  if (requested === domainName.value)
    state.value = result
}

onMounted(load)

// Clearing the state unmounts the form until the chosen domain's page has loaded.
watch(domainName, () => {
  state.value = null
  return load()
})
</script>

<template>
  <main class="space-y-6">
    <h1 class="sr-only">
      {{ $t('nav.bio') }}
    </h1>
    <Card>
      <CardHeader>
        <CardTitle>{{ $t('branding.bio.title') }}</CardTitle>
        <CardDescription>{{ $t('branding.bio.description') }}</CardDescription>
      </CardHeader>
      <CardContent class="space-y-4">
        <div v-if="multi" class="flex">
          <DashboardDomainSelect v-model="domain" />
        </div>
        <template v-if="state">
          <Alert>
            <!-- Other domains turn the home page on in NUXT_DOMAINS, not with NUXT_BIO_HOME. -->
            <AlertTitle v-if="domainName">
              {{ state.home ? $t('branding.bio.domain_home_on') : $t('branding.bio.domain_home_off') }}
            </AlertTitle>
            <AlertTitle v-else>
              {{ state.home ? $t('branding.bio.home_on') : $t('branding.bio.home_off') }}
            </AlertTitle>
          </Alert>
          <p v-if="state.updatedAt" class="text-sm text-muted-foreground">
            {{ $t('branding.qr_style.updated', { time: timeFormat.format(state.updatedAt), who: state.updatedBy || '-' }) }}
          </p>
          <DashboardBrandingBioPageForm :key="state.updatedAt ?? 0" :initial="state.page" :domain="domainName" @saved="load" />
        </template>
      </CardContent>
    </Card>
  </main>
</template>
