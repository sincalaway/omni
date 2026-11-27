import type { OmniCloudTeamPolicy } from './omni-cloud-team-policy'

export type OmniCloudCapabilityFlags = Record<string, boolean>

export type OmniCloudCapabilities = {
  flags: OmniCloudCapabilityFlags
  refreshedAt: number
  teamPolicy?: OmniCloudTeamPolicy
  /** The web console's https origin, as auth advertises it (its ticket URLs land there). */
  consoleOrigin?: string
}
