import { and, eq, isNull } from 'drizzle-orm'
import { RevokeApiKeySchema } from '#shared/schemas/admin'
import { apiKeys } from '../../database/schema'

defineRouteMeta({
  openAPI: { description: 'Revoke an API key: your own, or anyone\'s for admins. It stops working immediately.', security: [{ bearerAuth: [] }] },
})

export default eventHandler(async (event) => {
  const { id } = await readValidatedBody(event, RevokeApiKeySchema.parse)
  const actor = getActor(event)
  const db = useClickDb(event)
  const [row] = await db.select().from(apiKeys).where(eq(apiKeys.id, id)).limit(1)
  if (!row || (row.ownerEmail !== actor.email && actor.role !== 'admin'))
    throw createError({ status: 404, statusText: 'API key not found' })

  const now = Math.floor(Date.now() / 1000)
  const [revoked] = await db.update(apiKeys).set({ revokedAt: now, revokedBy: actor.email }).where(and(eq(apiKeys.id, id), isNull(apiKeys.revokedAt))).returning()
  if (revoked) {
    await recordActivitySafe(event, {
      action: 'api_key.revoke',
      targetType: 'user',
      targetId: row.id,
      targetLabel: `${row.ownerEmail} · ${row.name}`,
      before: { name: row.name, prefix: row.prefix, scopes: parseScopes(row.scopes) },
    })
  }
  return { revoked: !!revoked }
})
