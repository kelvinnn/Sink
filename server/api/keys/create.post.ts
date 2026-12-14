import { CreateApiKeySchema } from '#shared/schemas/admin'
import { apiKeys } from '../../database/schema'

defineRouteMeta({
  openAPI: { description: 'Create a personal API key. The key is returned once and cannot be shown again.', security: [{ bearerAuth: [] }] },
})

export default eventHandler(async (event) => {
  const body = await readValidatedBody(event, CreateApiKeySchema.parse)
  const actor = getActor(event)
  if (body.scopes.length && !hasRole(actor.role, 'editor'))
    throw createError({ status: 403, statusText: 'Viewers can only create read-only keys' })

  const key = generateApiKey()
  const now = Math.floor(Date.now() / 1000)
  const scopes = [...new Set(body.scopes)].sort()
  const [row] = await useClickDb(event).insert(apiKeys).values({
    id: `key_${crypto.randomUUID().replace(/-/g, '').slice(0, 20)}`,
    ownerEmail: actor.email,
    name: body.name,
    prefix: key.slice(0, 10),
    hash: await hashApiKey(key),
    scopes: scopes.join(','),
    createdAt: now,
    expiresAt: body.expiresInDays ? now + body.expiresInDays * 86_400 : null,
  }).returning()

  await recordActivitySafe(event, {
    action: 'api_key.create',
    targetType: 'user',
    targetId: row!.id,
    targetLabel: `${actor.email} · ${row!.name}`,
    after: { name: row!.name, prefix: row!.prefix, scopes: parseScopes(row!.scopes), expiresAt: row!.expiresAt },
  })
  setResponseStatus(event, 201)
  return {
    key,
    apiKey: { id: row!.id, name: row!.name, prefix: row!.prefix, scopes: parseScopes(row!.scopes), createdAt: row!.createdAt, expiresAt: row!.expiresAt },
  }
})
