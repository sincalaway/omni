import type { PreloadApi } from '../../../../../preload/api-types'
import {
  DEFAULT_LOCAL_OMNI_PROFILE_ID,
  createDefaultLocalOmniProfile
} from '../../../../../shared/omni-profiles/omni-profiles'
import { noopUnsubscribe } from '../web-storage'

export function createWebOmniProfilesApi(): Partial<PreloadApi> {
  const webOmniProfileAuthStatus = () =>
    Promise.resolve({
      activeProfileId: DEFAULT_LOCAL_OMNI_PROFILE_ID,
      configured: false,
      state: 'unconfigured' as const,
      persistence: 'none' as const,
      setupMessage: 'Omni Cloud sign-in is not available in the browser fallback.'
    })
  return {
    omniProfiles: {
      list: () =>
        Promise.resolve({
          activeProfileId: DEFAULT_LOCAL_OMNI_PROFILE_ID,
          profiles: [createDefaultLocalOmniProfile(0)],
          multiProfileUi: false
        }),
      authStatus: webOmniProfileAuthStatus,
      onAuthStatusChanged: () => noopUnsubscribe,
      onSignInProgressChanged: () => noopUnsubscribe,
      createLocal: () =>
        Promise.resolve({
          activeProfileId: DEFAULT_LOCAL_OMNI_PROFILE_ID,
          profiles: [createDefaultLocalOmniProfile(0)],
          profile: createDefaultLocalOmniProfile(0)
        }),
      createCloudLinked: async () => ({
        status: 'unconfigured',
        auth: await webOmniProfileAuthStatus()
      }),
      switchProfile: () => Promise.resolve({ status: 'already-active' }),
      transferProject: (args) =>
        Promise.resolve({
          status: 'duplicate-target',
          sourceProfileId: args.sourceProfileId,
          targetProfileId: args.targetProfileId,
          sourceRepoId: args.repoId,
          duplicateRepoId: args.repoId
        }),
      findProjectProfiles: async () => ({ projects: [] }),
      connectCurrent: async () => ({
        status: 'unconfigured',
        auth: await webOmniProfileAuthStatus()
      }),
      signInProgress: async () => null,
      cancelSignIn: async () => {},
      refreshAuth: async () => ({
        status: 'unconfigured',
        auth: await webOmniProfileAuthStatus()
      }),
      signOutCurrent: async () => ({
        status: 'signed-out',
        auth: await webOmniProfileAuthStatus(),
        activeProfileId: DEFAULT_LOCAL_OMNI_PROFILE_ID,
        profiles: [createDefaultLocalOmniProfile(0)]
      }),
      selectOrg: async () => ({
        status: 'unconfigured',
        auth: await webOmniProfileAuthStatus()
      }),
      orgMembersList: async () => ({ status: 'unconfigured' }),
      orgMemberInvite: async () => ({ status: 'unconfigured' }),
      orgInviteRevoke: async () => ({ status: 'unconfigured' }),
      orgMemberChangeRole: async () => ({ status: 'unconfigured' }),
      orgMemberRemove: async () => ({ status: 'unconfigured' }),
      openCloudConsole: async () => ({ status: 'unconfigured' })
    }
  }
}
