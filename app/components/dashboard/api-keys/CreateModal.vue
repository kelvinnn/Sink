<script setup lang="ts">
import { Check, Copy, KeyRound } from '@lucide/vue'
import { useClipboard } from '@vueuse/core'

// Fork: create a key, then show it once with setup instructions.
const emit = defineEmits<{
  created: []
}>()

const open = shallowRef(false)
const createdKey = shallowRef<string | null>(null)
const formId = 'api-key-create-form'
const { copy, copied } = useClipboard({ copiedDuring: 1500 })

function onCreated(key: string) {
  createdKey.value = key
  emit('created')
}

watch(open, (value) => {
  // Forget the key as soon as the dialog closes.
  if (!value)
    createdKey.value = null
})
</script>

<template>
  <ResponsiveModal
    v-model:open="open"
    :title="createdKey ? $t('admin.api_keys.created') : $t('admin.api_keys.create')"
    :description="createdKey ? $t('admin.api_keys.copy_now') : $t('admin.api_keys.description')"
    content-class="md:max-w-2xl"
    :prevent-close="!!createdKey"
  >
    <template #trigger>
      <Button size="sm">
        <KeyRound aria-hidden="true" class="size-4" />
        {{ $t('admin.api_keys.create') }}
      </Button>
    </template>

    <div v-if="createdKey" class="space-y-6">
      <div class="flex items-center gap-2">
        <code
          class="
            min-w-0 flex-1 rounded-md bg-muted p-2 font-mono text-xs break-all
          "
        >{{ createdKey }}</code>
        <Button variant="outline" size="sm" @click="copy(createdKey)">
          <Check v-if="copied" aria-hidden="true" class="size-4" />
          <Copy v-else aria-hidden="true" class="size-4" />
          {{ copied ? $t('admin.api_keys.copied') : $t('admin.api_keys.copy') }}
        </Button>
      </div>
      <div class="space-y-2">
        <p class="font-medium">
          {{ $t('admin.api_keys.setup_title') }}
        </p>
        <DashboardApiKeysSetup :api-key="createdKey" />
      </div>
    </div>
    <DashboardApiKeysCreateForm v-else-if="open" :form-id="formId" @created="onCreated" />

    <template #footer>
      <Button v-if="createdKey" @click="open = false">
        {{ $t('admin.api_keys.done') }}
      </Button>
      <Button v-else type="submit" :form="formId">
        {{ $t('admin.api_keys.create') }}
      </Button>
    </template>
  </ResponsiveModal>
</template>
