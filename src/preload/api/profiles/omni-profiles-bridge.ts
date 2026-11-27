import { ipcRenderer } from 'electron'
import type { PreloadApi } from '../../api-types'
import {
  OMNI_PROFILE_AUTH_STATUS_CHANGED_CHANNEL,
  OMNI_PROFILE_SIGN_IN_PROGRESS_CHANGED_CHANNEL,
  type OmniCloudSignInProgress,
  type OmniProfileListResult,
  type SwitchOmniProfileResult,
  type TransferOmniProfileProjectResult
} from '../../../shared/omni-profiles/omni-profiles'
import { prepareAndInvokeAppRestart } from '../../renderer/restart/renderer-restart-wiring'
import { awaitBeforeUnloadCheckpoint } from '../../renderer/renderer-runtime'

export const omniProfilesApi = {
  list: () => ipcRenderer.invoke('omniProfiles:list'),
  authStatus: () => ipcRenderer.invoke('omniProfiles:authStatus'),
  onAuthStatusChanged: (callback: () => void): (() => void) => {
    const listener = (): void => callback()
    ipcRenderer.on(OMNI_PROFILE_AUTH_STATUS_CHANGED_CHANNEL, listener)
    return () => ipcRenderer.removeListener(OMNI_PROFILE_AUTH_STATUS_CHANGED_CHANNEL, listener)
  },
  onSignInProgressChanged: (
    callback: (progress: OmniCloudSignInProgress | null) => void
  ): (() => void) => {
    const listener = (_event: unknown, progress: OmniCloudSignInProgress | null): void =>
      callback(progress)
    ipcRenderer.on(OMNI_PROFILE_SIGN_IN_PROGRESS_CHANGED_CHANNEL, listener)
    return () => ipcRenderer.removeListener(OMNI_PROFILE_SIGN_IN_PROGRESS_CHANGED_CHANNEL, listener)
  },
  createLocal: (args) => ipcRenderer.invoke('omniProfiles:createLocal', args),
  createCloudLinked: (args) => ipcRenderer.invoke('omniProfiles:createCloudLinked', args),
  switchProfile: (args) =>
    prepareAndInvokeAppRestart(
      window,
      (): Promise<SwitchOmniProfileResult> => ipcRenderer.invoke('omniProfiles:switch', args),
      awaitBeforeUnloadCheckpoint,
      (result) => result.status === 'relaunching'
    ),
  transferProject: async (args) => {
    const invoke = (): Promise<TransferOmniProfileProjectResult> =>
      ipcRenderer.invoke('omniProfiles:transferProject', args)
    if (args.mode !== 'move') {
      return invoke()
    }
    const current: OmniProfileListResult = await ipcRenderer.invoke('omniProfiles:list')
    if (args.sourceProfileId !== current.activeProfileId) {
      return invoke()
    }
    return prepareAndInvokeAppRestart(
      window,
      invoke,
      awaitBeforeUnloadCheckpoint,
      (result) => result.status === 'transferred' && result.willRelaunch === true
    )
  },
  findProjectProfiles: (args) => ipcRenderer.invoke('omniProfiles:findProjectProfiles', args),
  connectCurrent: () => ipcRenderer.invoke('omniProfiles:connectCurrent'),
  signInProgress: () => ipcRenderer.invoke('omniProfiles:signInProgress'),
  cancelSignIn: () => ipcRenderer.invoke('omniProfiles:cancelSignIn'),
  refreshAuth: () => ipcRenderer.invoke('omniProfiles:refreshAuth'),
  signOutCurrent: () => ipcRenderer.invoke('omniProfiles:signOutCurrent'),
  selectOrg: (args) => ipcRenderer.invoke('omniProfiles:selectOrg', args),
  orgMembersList: (args) => ipcRenderer.invoke('omniProfiles:orgMembersList', args),
  orgMemberInvite: (args) => ipcRenderer.invoke('omniProfiles:orgMemberInvite', args),
  orgInviteRevoke: (args) => ipcRenderer.invoke('omniProfiles:orgInviteRevoke', args),
  orgMemberChangeRole: (args) => ipcRenderer.invoke('omniProfiles:orgMemberChangeRole', args),
  orgMemberRemove: (args) => ipcRenderer.invoke('omniProfiles:orgMemberRemove', args),
  openCloudConsole: (args) => ipcRenderer.invoke('omniProfiles:openCloudConsole', args)
} satisfies PreloadApi['omniProfiles']
