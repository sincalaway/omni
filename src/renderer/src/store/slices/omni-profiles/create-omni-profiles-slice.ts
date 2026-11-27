import type { StateCreator } from 'zustand'
import { toast } from 'sonner'
import { translate } from '@/i18n/i18n'
import type {
  OmniCloudSignInProgress,
  OmniProfileAuthStatus,
  OmniProfileSummary,
  SwitchOmniProfileResult,
  TransferOmniProfileProjectArgs,
  TransferOmniProfileProjectResult
} from '../../../../../shared/omni-profiles/omni-profiles'
import type { AppState } from '../../types'
import {
  createOmniProfilesAuthActions,
  type OmniProfilesAuthActions
} from './omni-profiles-auth-actions'

export type OmniProfilesSlice = OmniProfilesAuthActions & {
  omniProfiles: OmniProfileSummary[]
  activeOmniProfileId: string | null
  omniProfileAuthStatus: OmniProfileAuthStatus | null
  omniProfileSignInProgress: OmniCloudSignInProgress | null
  omniProfilesMultiProfileUi: boolean
  omniProfilesLoading: boolean
  omniProfileSwitching: boolean
  fetchOmniProfiles: () => Promise<void>
  fetchOmniProfileAuthStatus: () => Promise<OmniProfileAuthStatus | null>
  createLocalOmniProfile: (name?: string) => Promise<OmniProfileSummary | null>
  switchOmniProfile: (profileId: string) => Promise<SwitchOmniProfileResult | null>
  transferOmniProfileProject: (
    args: TransferOmniProfileProjectArgs
  ) => Promise<TransferOmniProfileProjectResult | null>
}

export const createOmniProfilesSlice: StateCreator<AppState, [], [], OmniProfilesSlice> = (
  set,
  get,
  api
) => ({
  omniProfiles: [],
  activeOmniProfileId: null,
  omniProfileAuthStatus: null,
  omniProfileSignInProgress: null,
  omniProfilesMultiProfileUi: false,
  omniProfilesLoading: false,
  omniProfileSwitching: false,

  fetchOmniProfiles: async () => {
    set({ omniProfilesLoading: true })
    try {
      const [state, authStatus] = await Promise.all([
        window.api.omniProfiles.list(),
        window.api.omniProfiles.authStatus()
      ])
      set({
        activeOmniProfileId: state.activeProfileId,
        omniProfiles: state.profiles,
        omniProfilesMultiProfileUi: state.multiProfileUi,
        omniProfileAuthStatus: authStatus,
        omniProfilesLoading: false
      })
    } catch (err) {
      console.error('Failed to fetch Omni profiles:', err)
      set({ omniProfilesLoading: false })
    }
  },

  fetchOmniProfileAuthStatus: async () => {
    try {
      const authStatus = await window.api.omniProfiles.authStatus()
      set({ omniProfileAuthStatus: authStatus })
      return authStatus
    } catch (err) {
      console.error('Failed to fetch Omni profile auth status:', err)
      return null
    }
  },

  createLocalOmniProfile: async (name) => {
    try {
      const state = await window.api.omniProfiles.createLocal({ name })
      set({
        activeOmniProfileId: state.activeProfileId,
        omniProfiles: state.profiles
      })
      void get().fetchOmniProfileAuthStatus()
      return state.profile
    } catch (err) {
      console.error('Failed to create Omni profile:', err)
      toast.error(
        translate('auto.store.slices.omni.profiles.612f7f6861', 'Failed to create profile'),
        {
          description: err instanceof Error ? err.message : String(err)
        }
      )
      return null
    }
  },

  ...createOmniProfilesAuthActions(set, get, api),

  switchOmniProfile: async (profileId) => {
    if (!profileId || profileId === get().activeOmniProfileId) {
      return { status: 'already-active' }
    }
    set({ omniProfileSwitching: true })
    try {
      const result = await window.api.omniProfiles.switchProfile({ profileId })
      if (result?.status !== 'relaunching') {
        // Only actual relaunch locks switcher; stale already-active answers must unlock it.
        set({ omniProfileSwitching: false })
      }
      return result
    } catch (err) {
      console.error('Failed to switch Omni profile:', err)
      set({ omniProfileSwitching: false })
      toast.error(
        translate('auto.store.slices.omni.profiles.7d4bc516ee', 'Failed to switch profile'),
        {
          description: err instanceof Error ? err.message : String(err)
        }
      )
      return null
    }
  },

  transferOmniProfileProject: async (args) => {
    try {
      const result = await window.api.omniProfiles.transferProject(args)
      if (result.status === 'duplicate-target') {
        toast.error(
          translate(
            'auto.store.slices.omni.profiles.f518e89aa5',
            'Project already exists in that profile'
          )
        )
      }
      if (result.status === 'transferred' && result.willRelaunch) {
        set({ omniProfileSwitching: true })
      }
      return result
    } catch (err) {
      console.error('Failed to transfer Omni profile project:', err)
      toast.error(
        translate('auto.store.slices.omni.profiles.f03ae7f27b', 'Failed to transfer project'),
        {
          description: err instanceof Error ? err.message : String(err)
        }
      )
      return null
    }
  }
})
