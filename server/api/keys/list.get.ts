import { desc, eq } from 'drizzle-orm'
import { apiKeys } from '../../database/schema'

defineRouteMeta({
  openAPI: { description: 'Your API keys (admins see everyone\'s). The key itself is never returned.', security: [{ bearerAuth: [] }] },
})

export default eventHandler(async (event) => {
  const actor = getActor(event)
  const admin = actor.role === 'admin'
  const columns = {
    id: apiKeys.id,
    ownerEmail: apiKeys.ownerEmail,
    name: apiKeys.name,
    prefix: apiKeys.prefix,
    scopes: apiKeys.scopes,
    createdAt: apiKeys.createdAt,
    expiresAt: apiKeys.expiresAt,
    lastUsedAt: apiKeys.lastUsedAt,
    revokedAt: apiKeys.revokedAt,
    revokedBy: apiKeys.revokedBy,
  }
  const query = useClickDb(event).select(columns).from(apiKeys)
  const rows = await (admin ? query : query.where(eq(apiKeys.ownerEmail, actor.email))).orderBy(desc(apiKeys.createdAt))
  return { keys: rows.map(row => ({ ...row, scopes: parseScopes(row.scopes), mine: row.ownerEmail === actor.email })) }
})
