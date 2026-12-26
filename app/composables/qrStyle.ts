import type { QrStyle } from '#shared/schemas/settings'

// Fork: the default QR style (admin setting), one per short-link domain, loaded once per session.

export interface QrStyleState {
  style: QrStyle
  configured: boolean
  updatedAt: number | null
  updatedBy: string | null
}

const pending = new Map<string, Promise<QrStyleState | null>>()

/**
 * @param domain Name of a configured domain other than the default one; leave empty for the default
 *   domain. May be a ref or getter, so one component can follow a changing domain.
 */
export function useQrStyle(domain?: MaybeRefOrGetter<string | null | undefined>) {
  const styles = useState<Record<string, QrStyleState | null>>('qr-styles', () => ({}))
  const name = computed(() => toValue(domain) || '')
  const state = computed(() => styles.value[name.value] ?? null)

  async function load(force = false) {
    const key = name.value
    if (styles.value[key] && !force)
      return styles.value[key]!
    let request = pending.get(key)
    if (!request) {
      request = useAPI<QrStyleState>('/api/settings/qr-style', { query: key ? { domain: key } : undefined })
        .then(result => (styles.value = { ...styles.value, [key]: result })[key]!)
        .catch(() => null)
        .finally(() => pending.delete(key))
      pending.set(key, request)
    }
    return request
  }

  async function save(style: QrStyle) {
    await useAPI('/api/settings/qr-style', { method: 'POST', body: style, query: name.value ? { domain: name.value } : undefined })
    return load(true)
  }

  return { state, load, save }
}
