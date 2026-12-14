// Fork: authenticate personal API keys (`Authorization: Bearer snk_…`) before Sink's own auth.
// A valid key acts as its owner; 2.z-authz.ts then applies the owner's role and the key's scopes.
export default eventHandler(async (event) => {
  if (!event.path.startsWith('/api/'))
    return

  const token = getHeader(event, 'Authorization')?.replace(/^Bearer\s+/, '') || ''
  if (!token.startsWith(API_KEY_PREFIX))
    return

  const key = await findActiveApiKey(event, token)
  if (!key) {
    setResponseHeader(event, 'WWW-Authenticate', 'Bearer')
    throw createError({ status: 401, statusText: 'Invalid or revoked API key' })
  }

  event.context.authMethod = 'api-key'
  event.context.userID = key.id
  event.context.userEmail = key.ownerEmail
  event.context.apiKey = key
})
