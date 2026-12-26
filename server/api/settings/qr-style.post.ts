import { QrStyleSchema } from '#shared/schemas/settings'

defineRouteMeta({
  openAPI: {
    description: 'Save the default QR code style (admin only).',
    security: [{ bearerAuth: [] }],
  },
})

export default eventHandler(async (event) => {
  const style = await readValidatedBody(event, QrStyleSchema.parse)
  // Fork: one QR style per configured domain (`?domain=`).
  const domain = settingsDomain(event)
  const key = domainSettingKey('qr-style', domain)
  const before = await getSetting(event, key, QrStyleSchema)
  await putSetting(event, key, style)
  await recordActivitySafe(event, {
    action: 'settings.update',
    targetType: 'system',
    targetId: key,
    targetLabel: domain ? `QR style (${domain})` : 'QR style',
    before: before.configured ? settingSnapshot(before.value) : null,
    after: settingSnapshot(style),
  })
  return { style, configured: true }
})
