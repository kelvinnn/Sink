<script setup lang="ts">
definePageMeta({
  layout: 'dashboard',
})

// Fork: admin page for the default QR code style, one per short-link domain.
const { multi, findDomain, domainParam } = useDomains()
const { origin: shortLinkOrigin } = useShortLinkBase()
const domain = shallowRef<string>()
// Undefined for the default domain, so single-domain requests stay unchanged.
const domainName = computed(() => domainParam(domain.value))
const { state, load } = useQrStyle(domainName)
const origin = computed(() => (multi.value ? findDomain(domain.value)?.origin : undefined) ?? shortLinkOrigin.value)
const formKey = shallowRef(0)
const timeFormat = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' })

onMounted(() => load(true))

// Remount the form once the chosen domain's style is fresh.
watch(domainName, async () => {
  await load(true)
  formKey.value++
})
</script>

<template>
  <main class="space-y-6">
    <h1 class="sr-only">
      {{ $t('nav.qr_style') }}
    </h1>
    <Card>
      <CardHeader>
        <CardTitle>{{ $t('branding.qr_style.title') }}</CardTitle>
        <CardDescription>{{ $t('branding.qr_style.description') }}</CardDescription>
      </CardHeader>
      <CardContent class="space-y-4">
        <div v-if="multi" class="flex">
          <DashboardDomainSelect v-model="domain" />
        </div>
        <template v-if="state">
          <Alert v-if="!state.configured">
            <AlertTitle>{{ $t('branding.qr_style.not_configured') }}</AlertTitle>
          </Alert>
          <p v-else-if="state.updatedAt" class="text-sm text-muted-foreground">
            {{ $t('branding.qr_style.updated', { time: timeFormat.format(state.updatedAt), who: state.updatedBy || '-' }) }}
          </p>
          <DashboardBrandingQrStyleForm
            :key="`${domainName ?? ''}:${formKey}`"
            :initial="state.style"
            :domain="domainName"
            :preview-data="`${origin}/example`"
            @saved="formKey++"
          />
        </template>
      </CardContent>
    </Card>
  </main>
</template>
