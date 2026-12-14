<script setup lang="ts">
import { Check, Copy } from '@lucide/vue'
import { useClipboard } from '@vueuse/core'

// Fork: copy-paste setup for MCP clients. `apiKey` is shown only right after creation.
const props = defineProps<{
  apiKey: string
}>()

const { origin } = useShortLinkBase()
const mcpUrl = computed(() => `${origin.value}/api/mcp`)

const claudeCode = computed(() => `claude mcp add --transport http --scope user sink ${mcpUrl.value} --header "Authorization: Bearer ${props.apiKey}"`)
const codex = computed(() => `[mcp_servers.sink]\nurl = "${mcpUrl.value}"\nbearer_token_env_var = "SINK_API_KEY"`)
const codexEnv = computed(() => `export SINK_API_KEY="${props.apiKey}"`)

const { copy, copied, text } = useClipboard({ copiedDuring: 1500 })
</script>

<template>
  <div class="space-y-4 text-sm">
    <div class="space-y-1">
      <p class="font-medium">
        {{ $t('admin.api_keys.setup_claude_code') }}
      </p>
      <div class="flex items-start gap-2">
        <pre
          class="min-w-0 flex-1 overflow-x-auto rounded-md bg-muted p-2 text-xs"
        >{{ claudeCode }}</pre>
        <Button variant="outline" size="icon-sm" :aria-label="$t('admin.api_keys.copy')" @click="copy(claudeCode)">
          <Check
            v-if="copied && text === claudeCode" aria-hidden="true" class="
              size-4
            "
          />
          <Copy v-else aria-hidden="true" class="size-4" />
        </Button>
      </div>
    </div>
    <div class="space-y-1">
      <p class="font-medium">
        {{ $t('admin.api_keys.setup_codex') }}
      </p>
      <div class="flex items-start gap-2">
        <pre
          class="min-w-0 flex-1 overflow-x-auto rounded-md bg-muted p-2 text-xs"
        >{{ codex }}</pre>
        <Button variant="outline" size="icon-sm" :aria-label="$t('admin.api_keys.copy')" @click="copy(codex)">
          <Check
            v-if="copied && text === codex" aria-hidden="true" class="size-4"
          />
          <Copy v-else aria-hidden="true" class="size-4" />
        </Button>
      </div>
      <div class="flex items-start gap-2">
        <pre
          class="min-w-0 flex-1 overflow-x-auto rounded-md bg-muted p-2 text-xs"
        >{{ codexEnv }}</pre>
        <Button variant="outline" size="icon-sm" :aria-label="$t('admin.api_keys.copy')" @click="copy(codexEnv)">
          <Check
            v-if="copied && text === codexEnv" aria-hidden="true" class="size-4"
          />
          <Copy v-else aria-hidden="true" class="size-4" />
        </Button>
      </div>
    </div>
    <p class="text-muted-foreground">
      {{ $t('admin.api_keys.setup_claude_ai', { url: mcpUrl }) }}
    </p>
  </div>
</template>
