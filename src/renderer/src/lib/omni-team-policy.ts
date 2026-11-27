import { useAppStore } from '@/store'
import {
  isOmniCloudTeamFeatureBlocked,
  type OmniCloudTeamFeatureFlag
} from '../../../shared/omni-profiles/omni-cloud-team-policy'

export function useOmniTeamFeatureBlocked(flag: OmniCloudTeamFeatureFlag): boolean {
  return useAppStore((state) => isOmniCloudTeamFeatureBlocked(state.omniProfileAuthStatus, flag))
}
