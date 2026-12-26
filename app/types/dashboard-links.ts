import type { Link, LinkFormData, LinkListResponse, LinkSearchItem } from '@/types'

export type DashboardLinkStatus = 'active' | 'expired'

export type DashboardLink = Link & {
  tags?: string[]
}

export type DashboardLinkFormData = Omit<LinkFormData, 'tags'> & {
  tags: string[]
  /** Fork: domain of the link when it is not the default one. */
  domain?: string
}

export type DashboardLinkSearchItem = LinkSearchItem & {
  expiration?: number
  tags?: string[]
}

export type DashboardLinkListResponse = Omit<LinkListResponse, 'links'> & {
  links: DashboardLink[]
}
