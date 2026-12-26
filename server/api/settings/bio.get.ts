import { BioPageSchema } from '#shared/schemas/settings'
import { findDomain } from '#shared/utils/domains'

defineRouteMeta({
  openAPI: {
    description: 'Links page ("link in bio") settings: title, logo, colours and ordered short-link buttons.',
    security: [{ bearerAuth: [] }],
  },
})

export default eventHandler(async (event) => {
  // Fork: one links page per configured domain (`?domain=`).
  const domain = settingsDomain(event)
  const setting = await getSetting(event, domainSettingKey('bio', domain), BioPageSchema)
  return { page: setting.value, configured: setting.configured, updatedAt: setting.updatedAt, updatedBy: setting.updatedBy, home: !!findDomain(getDomainConfig(event), domain)?.bioHome }
})
