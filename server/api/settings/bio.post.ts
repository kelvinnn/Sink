import { BioPageSchema } from '#shared/schemas/settings'
import { makeLinkKey } from '#shared/utils/link-key'

defineRouteMeta({
  openAPI: {
    description: 'Save the links page (admin only). Buttons must point to existing short links; the page path must not be a link slug.',
    security: [{ bearerAuth: [] }],
  },
})

export default eventHandler(async (event) => {
  const page = await readValidatedBody(event, BioPageSchema.parse)
  // Fork: one links page per configured domain (`?domain=`); its buttons are links of that domain.
  const domain = settingsDomain(event)
  const key = domainSettingKey('bio', domain)
  if (await getAuthoritativeLink(event, normalizeSlug(event, makeLinkKey(domain, page.path))))
    throw createError({ status: 409, statusText: `"${page.path}" is already a short link; choose another path for the links page` })
  const missing: string[] = []
  for (const button of page.buttons) {
    if (!await getAuthoritativeLink(event, normalizeSlug(event, makeLinkKey(domain, button.slug))))
      missing.push(button.slug)
  }
  if (missing.length)
    throw createError({ status: 422, statusText: `These buttons point to short links that do not exist: ${missing.join(', ')}`, data: { missing } })

  const before = await getSetting(event, key, BioPageSchema)
  await putSetting(event, key, page)
  await recordActivitySafe(event, {
    action: 'settings.update',
    targetType: 'system',
    targetId: key,
    targetLabel: domain ? `Links page (${domain})` : 'Links page',
    before: before.configured ? settingSnapshot(before.value) : null,
    after: settingSnapshot(page),
  })
  return { page, configured: true }
})
