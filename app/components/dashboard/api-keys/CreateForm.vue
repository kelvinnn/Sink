<script setup lang="ts">
import { useForm } from '@tanstack/vue-form'
import { toast } from 'vue-sonner'
import { CreateApiKeySchema } from '#shared/schemas/admin'

// Fork: create a personal API key.
const props = defineProps<{
  formId: string
}>()

const emit = defineEmits<{
  created: [key: string]
}>()

const { t } = useI18n()
const { canEdit } = useDashboardSession()

interface ApiKeyFormValues {
  name: string
  create: boolean
  edit: boolean
  delete: boolean
  expiry: string
}

const defaultValues: ApiKeyFormValues = { name: '', create: canEdit.value, edit: false, delete: false, expiry: 'never' }
const expiries = ['never', '30', '90', '365'] as const

const form = useForm({
  defaultValues,
  onSubmit: async ({ value }) => {
    const scopes = (['create', 'edit', 'delete'] as const).filter(scope => value[scope])
    try {
      const result = await useAPI<{ key: string }>('/api/keys/create', {
        method: 'POST',
        body: CreateApiKeySchema.parse({ name: value.name, scopes, expiresInDays: value.expiry === 'never' ? null : Number(value.expiry) }),
      })
      toast.success(t('admin.api_keys.created'))
      emit('created', result.key)
    }
    catch (error) {
      toast.error(t('admin.api_keys.create_failed'), { description: (error as { data?: { statusMessage?: string } })?.data?.statusMessage })
    }
  },
})

const validateName = makeZodValidator(CreateApiKeySchema.shape.name)
</script>

<template>
  <form :id="props.formId" class="space-y-4" @submit.prevent="form.handleSubmit">
    <FieldGroup>
      <form.Field v-slot="{ field }" name="name" :validators="{ onBlur: validateName, onSubmit: validateName }">
        <Field :data-invalid="isInvalid(field)">
          <FieldLabel :for="field.name">
            {{ $t('admin.api_keys.name') }}
          </FieldLabel>
          <Input
            :id="field.name"
            autocomplete="off"
            maxlength="64"
            :placeholder="$t('admin.api_keys.name_placeholder')"
            :model-value="field.state.value"
            :aria-invalid="getAriaInvalid(field)"
            @blur="field.handleBlur"
            @update:model-value="field.handleChange(String($event))"
          />
          <FieldError v-if="isInvalid(field)" :errors="field.state.meta.errors" />
        </Field>
      </form.Field>

      <FieldSet>
        <FieldLegend variant="label">
          {{ $t('admin.api_keys.permissions') }}
        </FieldLegend>
        <p class="text-sm text-muted-foreground">
          {{ $t('admin.api_keys.read_always') }}
        </p>
        <form.Field v-for="scope in (['create', 'edit', 'delete'] as const)" v-slot="{ field }" :key="scope" :name="scope">
          <Field orientation="horizontal">
            <Checkbox
              :id="`api-key-${scope}`"
              :disabled="!canEdit"
              :model-value="field.state.value"
              @update:model-value="field.handleChange($event === true)"
            />
            <FieldLabel :for="`api-key-${scope}`" class="font-normal">
              {{ $t(`admin.api_keys.scope_${scope}`) }}
            </FieldLabel>
          </Field>
        </form.Field>
      </FieldSet>

      <form.Field v-slot="{ field }" name="expiry">
        <Field>
          <FieldLabel :for="field.name">
            {{ $t('admin.api_keys.expiry') }}
          </FieldLabel>
          <NativeSelect :id="field.name" :model-value="field.state.value" @update:model-value="field.handleChange(String($event))">
            <NativeSelectOption v-for="expiry in expiries" :key="expiry" :value="expiry">
              {{ $t(`admin.api_keys.expiry_${expiry}`) }}
            </NativeSelectOption>
          </NativeSelect>
        </Field>
      </form.Field>
    </FieldGroup>
  </form>
</template>
