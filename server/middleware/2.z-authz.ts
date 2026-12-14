// Fork: role check for every authenticated API request. Runs right after 2.auth.ts
// (which has already rejected unauthenticated requests).
export default eventHandler(async (event) => {
  if (!event.path.startsWith('/api/') || !event.context.authMethod)
    return

  // Fork: API keys may only call a short list of routes, and creating needs the create scope.
  if (event.context.authMethod === 'api-key') {
    const path = getRequestURL(event).pathname
    if (!isApiKeyPathAllowed(path))
      throw createError({ status: 403, statusText: 'API keys cannot use this endpoint' })
  }

  const role = await resolveRole(event)
  if (event.context.authMethod === 'api-key' && getRequestURL(event).pathname.startsWith('/api/link/create') && !hasScope(event, 'create'))
    throw createError({ status: 403, statusText: 'This API key cannot create links' })
  const needed = requiredRole(event.method, getRequestURL(event).pathname)
  if (!hasRole(role, needed)) {
    throw createError({
      status: 403,
      statusText: `Requires the ${needed} role`,
    })
  }

  // Record exports of link data made through upstream routes (first page only).
  const { pathname, searchParams } = getRequestURL(event)
  if (pathname === '/api/link/export' && !searchParams.get('cursor'))
    await recordActivitySafe(event, { action: 'links.export', targetType: 'links', note: searchParams.get('status') || undefined })
  else if (pathname === '/api/backup' && event.method === 'POST')
    await recordActivitySafe(event, { action: 'links.backup', targetType: 'links' })
})
