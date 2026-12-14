<script setup lang="ts">
import { toast } from 'vue-sonner'

// Fork: personal API keys for MCP clients and scripts.
definePageMeta({
  layout: 'dashboard',
})

interface ApiKeyRow {
  id: string
  ownerEmail: string
  name: string
  prefix: string
  scopes: string[]
  createdAt: number
  expiresAt: number | null
  lastUsedAt: number | null
  revokedAt: number | null
  mine: boolean
}

const { t, locale } = useI18n()
const { isAdmin } = useDashboardSession()
const keys = ref<ApiKeyRow[]>([])
const loading = shallowRef(true)
const pending = ref<ApiKeyRow | null>(null)
const revokeOpen = shallowRef(false)

async function load() {
  loading.value = true
  try {
    keys.value = (await useAPI<{ keys: ApiKeyRow[] }>('/api/keys/list')).keys
  }
  finally {
    loading.value = false
  }
}

function status(key: ApiKeyRow): 'active' | 'revoked' | 'expired' {
  if (key.revokedAt)
    return 'revoked'
  if (key.expiresAt && key.expiresAt <= Date.now() / 1000)
    return 'expired'
  return 'active'
}

function askRevoke(key: ApiKeyRow) {
  pending.value = key
  revokeOpen.value = true
}

async function revoke() {
  if (!pending.value)
    return
  await useAPI('/api/keys/revoke', { method: 'POST', body: { id: pending.value.id } })
  toast.success(t('admin.api_keys.revoked_toast'))
  await load()
}

onMounted(load)
</script>

<template>
  <main class="space-y-6">
    <h1 class="sr-only">
      {{ $t('nav.api_keys') }}
    </h1>
    <Teleport to="#dashboard-header-actions" defer>
      <DashboardApiKeysCreateModal @created="load" />
    </Teleport>

    <Card>
      <CardHeader>
        <CardTitle>{{ $t('admin.api_keys.title') }}</CardTitle>
        <CardDescription>{{ $t('admin.api_keys.description') }}</CardDescription>
      </CardHeader>
      <CardContent class="overflow-x-auto">
        <Table class="min-w-3xl table-fixed">
          <TableHeader>
            <TableRow>
              <TableHead class="w-48">
                {{ $t('admin.api_keys.name') }}
              </TableHead>
              <TableHead v-if="isAdmin" class="w-48">
                {{ $t('admin.api_keys.owner') }}
              </TableHead>
              <TableHead class="w-32">
                {{ $t('admin.api_keys.key') }}
              </TableHead>
              <TableHead>{{ $t('admin.api_keys.permissions') }}</TableHead>
              <TableHead class="w-28">
                {{ $t('admin.api_keys.last_used') }}
              </TableHead>
              <TableHead class="w-28">
                {{ $t('admin.api_keys.expires') }}
              </TableHead>
              <TableHead class="w-24">
                {{ $t('admin.api_keys.status') }}
              </TableHead>
              <TableHead class="w-24 text-right" />
            </TableRow>
          </TableHeader>
          <TableBody>
            <TableEmpty v-if="!loading && keys.length === 0" :colspan="isAdmin ? 8 : 7">
              {{ $t('admin.api_keys.empty') }}
            </TableEmpty>
            <TableRow v-for="key in keys" :key="key.id">
              <TableCell class="truncate font-medium" :title="key.name">
                {{ key.name }}
              </TableCell>
              <TableCell v-if="isAdmin" class="truncate" :title="key.ownerEmail">
                {{ key.ownerEmail }}
              </TableCell>
              <TableCell class="font-mono text-xs">
                {{ key.prefix }}…
              </TableCell>
              <TableCell>
                <div class="flex flex-wrap gap-1">
                  <Badge v-for="scope in key.scopes" :key="scope" variant="outline">
                    {{ scope }}
                  </Badge>
                </div>
              </TableCell>
              <TableCell
                class="whitespace-nowrap text-muted-foreground tabular-nums"
              >
                {{ key.lastUsedAt ? shortDate(key.lastUsedAt, locale) : $t('admin.api_keys.never_used') }}
              </TableCell>
              <TableCell
                class="whitespace-nowrap text-muted-foreground tabular-nums"
              >
                {{ key.expiresAt ? shortDate(key.expiresAt, locale) : $t('admin.api_keys.no_expiry') }}
              </TableCell>
              <TableCell>
                <Badge :variant="status(key) === 'active' ? 'secondary' : 'outline'">
                  {{ $t(`admin.api_keys.${status(key)}`) }}
                </Badge>
              </TableCell>
              <TableCell class="text-right">
                <Button v-if="status(key) === 'active'" variant="outline" size="sm" @click="askRevoke(key)">
                  {{ $t('admin.api_keys.revoke') }}
                </Button>
              </TableCell>
            </TableRow>
          </TableBody>
        </Table>
      </CardContent>
    </Card>

    <DashboardApiKeysRevokeDialog v-model:open="revokeOpen" :name="pending?.name ?? ''" @confirm="revoke" />
  </main>
</template>
