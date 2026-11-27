import type { StateCreator } from 'zustand'
import { toast } from 'sonner'
import { translate } from '@/i18n/i18n'
import type {
  ConnectCurrentOmniProfileResult,
  CreateCloudLinkedOmniProfileResult,
  RefreshCurrentOmniProfileAuthResult,
  SelectOmniProfileOrgResult,
  SignOutCurrentOmniProfileResult
} from '../../../../../shared/omni-profiles/omni-profiles'
import type { AppState } from '../../types'

export type OmniProfilesAuthActions = {
  createCloudLinkedOmniProfile: (args: {
    orgId?: string
    name?: string
  }) => Promise<CreateCloudLinkedOmniProfileResult | null>
  connectCurrentOmniProfile: () => Promise<ConnectCurrentOmniProfileResult | null>
  refreshCurrentOmniProfileAuth: () => Promise<RefreshCurrentOmniProfileAuthResult | null>
  signOutCurrentOmniProfile: () => Promise<SignOutCurrentOmniProfileResult | null>
  selectOmniProfileOrg: (orgId: string) => Promise<SelectOmniProfileOrgResult | null>
}

export const createOmniProfilesAuthActions: StateCreator<
  AppState,
  [],
  [],
  OmniProfilesAuthActions
> = (set, get) => {
  let nextConnectAttempt = 0
  let appliedConnectAttempt = 0

  return {
    createCloudLinkedOmniProfile: async (args) => {
      try {
        const result = await window.api.omniProfiles.createCloudLinked(args)
        set({
          omniProfileAuthStatus: result.auth,
          ...(result.status === 'created'
            ? {
                activeOmniProfileId: result.activeProfileId,
                omniProfiles: result.profiles
              }
            : {})
        })
        if (result.status === 'created') {
          toast.success(
            translate('auto.store.slices.omni.profiles.319d7cf39b', 'Cloud profile created')
          )
        } else if (result.status === 'reconnect-required') {
          toast.error(
            translate('auto.store.slices.omni.profiles.d6e764e7db', 'Reconnect this profile')
          )
        } else if (result.status === 'failed') {
          toast.error(
            translate(
              'auto.store.slices.omni.profiles.f0c9e11a6d',
              'Failed to create cloud profile'
            ),
            { description: result.error }
          )
        }
        return result
      } catch (err) {
        console.error('Failed to create Omni cloud profile:', err)
        toast.error(
          translate('auto.store.slices.omni.profiles.f0c9e11a6d', 'Failed to create cloud profile'),
          {
            description: err instanceof Error ? err.message : String(err)
          }
        )
        return null
      }
    },

    connectCurrentOmniProfile: async () => {
      const attempt = ++nextConnectAttempt
      try {
        // Pending PKCE must not block retry; newer linked waits supersede older callbacks.
        const result = await window.api.omniProfiles.connectCurrent()
        if (attempt < appliedConnectAttempt) {
          return result
        }
        const alreadyConnected = get().omniProfileAuthStatus?.state === 'connected'
        set({
          omniProfileAuthStatus: result.auth,
          ...(result.status === 'connected'
            ? {
                activeOmniProfileId: result.activeProfileId,
                omniProfiles: result.profiles
              }
            : {})
        })
        if (result.status === 'connected') {
          appliedConnectAttempt = attempt
          if (!alreadyConnected) {
            toast.success(
              translate('auto.store.slices.omni.profiles.9fcb07a796', 'Profile connected')
            )
          }
        } else if (result.status === 'unconfigured') {
          toast.error(
            translate(
              'auto.store.slices.omni.profiles.8b8fa73174',
              'Omni Cloud sign-in is not configured'
            ),
            {
              description: result.auth.setupMessage
            }
          )
        } else if (result.status === 'timed-out' && !alreadyConnected) {
          toast.error(
            translate('auto.store.slices.omni.profiles.signInTimedOut', 'Sign-in timed out')
          )
        } else if (
          result.status === 'failed' &&
          !alreadyConnected &&
          result.auth.state !== 'connected'
        ) {
          toast.error(
            translate('auto.store.slices.omni.profiles.33290e88ed', 'Failed to connect profile'),
            { description: result.error }
          )
        }
        return result
      } catch (err) {
        console.error('Failed to connect Omni profile:', err)
        if (
          attempt >= appliedConnectAttempt &&
          get().omniProfileAuthStatus?.state !== 'connected'
        ) {
          toast.error(
            translate('auto.store.slices.omni.profiles.33290e88ed', 'Failed to connect profile'),
            {
              description: err instanceof Error ? err.message : String(err)
            }
          )
        }
        return null
      }
    },

    refreshCurrentOmniProfileAuth: async () => {
      try {
        const result = await window.api.omniProfiles.refreshAuth()
        set({
          omniProfileAuthStatus: result.auth,
          ...(result.status === 'refreshed'
            ? {
                activeOmniProfileId: result.activeProfileId,
                omniProfiles: result.profiles
              }
            : {})
        })
        if (result.status === 'reconnect-required') {
          toast.error(
            translate('auto.store.slices.omni.profiles.d6e764e7db', 'Reconnect this profile')
          )
        } else if (result.status === 'failed') {
          toast.error(
            translate(
              'auto.store.slices.omni.profiles.2f6c78a039',
              'Failed to refresh profile auth'
            ),
            { description: result.error }
          )
        }
        return result
      } catch (err) {
        console.error('Failed to refresh Omni profile auth:', err)
        toast.error(
          translate('auto.store.slices.omni.profiles.2f6c78a039', 'Failed to refresh profile auth'),
          {
            description: err instanceof Error ? err.message : String(err)
          }
        )
        return null
      }
    },

    signOutCurrentOmniProfile: async () => {
      nextConnectAttempt += 1
      appliedConnectAttempt = nextConnectAttempt
      try {
        const result = await window.api.omniProfiles.signOutCurrent()
        set({
          activeOmniProfileId: result.activeProfileId,
          omniProfiles: result.profiles,
          omniProfileAuthStatus: result.auth
        })
        if (result.auth.state !== 'connected') {
          toast.success(
            translate('auto.store.slices.omni.profiles.a37b5e6d37', 'Signed out of Omni')
          )
        }
        return result
      } catch (err) {
        console.error('Failed to sign out of Omni profile:', err)
        toast.error(translate('auto.store.slices.omni.profiles.83600521e7', 'Failed to sign out'), {
          description: err instanceof Error ? err.message : String(err)
        })
        return null
      }
    },

    selectOmniProfileOrg: async (orgId) => {
      try {
        const result = await window.api.omniProfiles.selectOrg({ orgId })
        set({
          omniProfileAuthStatus: result.auth,
          ...(result.status === 'selected'
            ? {
                activeOmniProfileId: result.activeProfileId,
                omniProfiles: result.profiles
              }
            : {})
        })
        if (result.status === 'reconnect-required') {
          toast.error(
            translate('auto.store.slices.omni.profiles.d6e764e7db', 'Reconnect this profile')
          )
        } else if (result.status === 'failed') {
          toast.error(
            translate(
              'auto.store.slices.omni.profiles.76deec8f58',
              'Failed to switch organization'
            ),
            { description: result.error }
          )
        }
        return result
      } catch (err) {
        console.error('Failed to switch Omni profile org:', err)
        toast.error(
          translate('auto.store.slices.omni.profiles.76deec8f58', 'Failed to switch organization'),
          {
            description: err instanceof Error ? err.message : String(err)
          }
        )
        return null
      }
    }
  }
}
