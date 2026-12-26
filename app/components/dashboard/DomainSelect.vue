<script setup lang="ts">
// Fork: picks one of the configured short-link domains. Renders nothing when only one domain is
// configured, so single-domain dashboards look exactly as before.
const props = withDefaults(defineProps<{
  /** Offer "All domains" (the model is then `undefined`). */
  allowAll?: boolean
  disabled?: boolean
}>(), {
  allowAll: false,
  disabled: false,
})

/** Domain name; `undefined` means all domains (with `allowAll`) or the default domain. */
const model = defineModel<string | undefined>()

const { domains, multi, defaultDomain } = useDomains()
const allValue = '__sink_all_domains__'
const selected = computed(() => model.value ?? (props.allowAll ? allValue : defaultDomain.value.domain))

function select(value: unknown) {
  model.value = typeof value === 'string' && value !== allValue ? value : undefined
}
</script>

<template>
  <Select v-if="multi" :model-value="selected" :disabled="disabled" @update:model-value="select">
    <SelectTrigger
      class="
        min-w-0 flex-1
        md:w-48 md:flex-none
      "
      :aria-label="$t('dashboard.domain.label')"
    >
      <SelectValue :placeholder="$t('dashboard.domain.label')" />
    </SelectTrigger>
    <SelectContent>
      <SelectItem v-if="allowAll" :value="allValue">
        {{ $t('dashboard.domain.all') }}
      </SelectItem>
      <SelectItem v-for="item in domains" :key="item.domain" :value="item.domain">
        {{ item.domain }}
      </SelectItem>
    </SelectContent>
  </Select>
</template>
