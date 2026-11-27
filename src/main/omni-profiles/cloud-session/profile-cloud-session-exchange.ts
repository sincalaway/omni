import type {
  OmniCloudCapabilities,
  OmniCloudOrgSummary,
  OmniProfileCloudSummary
} from '../../../shared/omni-profiles/omni-profiles'

export type OmniCloudSessionExchangeResponse = {
  accessToken: string
  refreshToken: string
  expiresAt: number
  cloud: OmniProfileCloudSummary
  organizations?: OmniCloudOrgSummary[]
  capabilities: OmniCloudCapabilities
}
