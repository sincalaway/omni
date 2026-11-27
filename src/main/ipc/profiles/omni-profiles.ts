import { ipcMain, type WebContents } from 'electron'
import type { Store } from '../../persistence/loading-store/store'
import { relaunchApp, type AppRelaunchReason } from '../../startup/quit/app-relaunch'
import { quitProcess } from '../../startup/quit/process-quit-request'
import type {
  CreateLocalOmniProfileArgs,
  CreateLocalOmniProfileResult,
  CreateCloudLinkedOmniProfileArgs,
  CreateCloudLinkedOmniProfileResult,
  FindOmniProfileProjectsByPathArgs,
  FindOmniProfileProjectsByPathResult,
  OmniProfileListResult,
  RefreshCurrentOmniProfileAuthResult,
  SwitchOmniProfileArgs,
  SwitchOmniProfileResult,
  TransferOmniProfileProjectArgs,
  TransferOmniProfileProjectResult,
  ConnectCurrentOmniProfileResult,
  OmniProfileAuthStatus,
  OmniCloudSignInProgress,
  SelectOmniProfileOrgArgs,
  SelectOmniProfileOrgResult,
  SignOutCurrentOmniProfileResult
} from '../../../shared/omni-profiles/omni-profiles'
import {
  createLocalOmniProfile,
  getOmniProfileListState,
  setActiveOmniProfile
} from '../../omni-profiles/profile-index-store'
import { initializeNewOmniProfileState } from '../../omni-profiles/storage/new-profile-state'
import { getProfileUserDataPath } from '../../omni-profiles/profile-storage-paths'
import { isMultiProfileUiEnabled } from '../../omni-profiles/profile-ui-scope'
import { transferOmniProfileProject } from '../../omni-profiles/project-transfer/profile-project-transfer'
import { transferActiveProfileProject } from '../../omni-profiles/project-transfer/profile-active-transfer'
import { findOmniProfileProjectsByPath } from '../../omni-profiles/catalog/profile-project-presence'
import {
  flushActiveProfileBeforeFileMutation,
  flushActiveProfileBeforeRelaunch
} from '../../omni-profiles/storage/profile-persistence-deadline'
import { normalizeExecutionHostId } from '../../../shared/execution-host/execution-host'
import type { OmniAccountService } from '../../omni-profiles/omni-account-service'
import { registerOmniProfileOrgMemberHandlers } from './omni-profile-org-members-handlers'
import {
  isOmniCloudConsoleSection,
  type OmniCloudConsoleOpenResult
} from '../../../shared/omni-cloud-console'
import { onOmniCloudSessionInvalidated } from '../../omni-profiles/cloud-session/profile-cloud-session-invalidation'
import {
  broadcastOmniProfileAuthStatusChanged,
  broadcastOmniProfileSignInProgressChanged,
  broadcastTeamPolicyChanges
} from './omni-profile-auth-status-broadcast'
import {
  cancelOmniCloudSignIn,
  getOmniCloudSignInProgress,
  onOmniCloudSignInProgressChanged
} from '../../omni-profiles/cloud-auth/profile-cloud-sign-in-progress'
import { profileIdFromArgs } from './omni-profile-id-arg'
import { transferProjectArgsFromUnknown } from './omni-profile-project-transfer-args'

type RegisterOmniProfileHandlersOptions = {
  onBeforeRelaunch?: () => void | Promise<void>
}

function findProjectsByPathArgsFromUnknown(args: unknown): FindOmniProfileProjectsByPathArgs {
  if (!args || typeof args !== 'object') {
    throw new Error('invalid_omni_profile_project_path')
  }
  const candidate = args as FindOmniProfileProjectsByPathArgs
  const path = typeof candidate.path === 'string' ? candidate.path.trim() : ''
  if (!path) {
    throw new Error('invalid_omni_profile_project_path')
  }
  let executionHostId: FindOmniProfileProjectsByPathArgs['executionHostId'] = null
  if (candidate.executionHostId !== null && candidate.executionHostId !== undefined) {
    if (typeof candidate.executionHostId !== 'string') {
      throw new Error('invalid_omni_profile_project_path')
    }
    executionHostId = normalizeExecutionHostId(candidate.executionHostId)
    if (!executionHostId) {
      throw new Error('invalid_omni_profile_project_path')
    }
  }
  return {
    path,
    connectionId:
      typeof candidate.connectionId === 'string' ? candidate.connectionId.trim() || null : null,
    executionHostId,
    excludeProfileId:
      typeof candidate.excludeProfileId === 'string'
        ? candidate.excludeProfileId.trim() || null
        : null
  }
}

function orgIdFromUnknown(args: unknown): string {
  if (!args || typeof args !== 'object') {
    throw new Error('invalid_omni_profile_org_selection')
  }
  const orgId = (args as SelectOmniProfileOrgArgs).orgId?.trim()
  if (!orgId) {
    throw new Error('invalid_omni_profile_org_selection')
  }
  return orgId
}

function createCloudLinkedProfileArgsFromUnknown(args: unknown): CreateCloudLinkedOmniProfileArgs {
  if (!args || typeof args !== 'object') {
    return {}
  }
  const candidate = args as CreateCloudLinkedOmniProfileArgs
  const orgId = typeof candidate.orgId === 'string' ? candidate.orgId.trim() : undefined
  const name = typeof candidate.name === 'string' ? candidate.name.trim() : undefined
  return {
    ...(orgId ? { orgId } : {}),
    ...(name ? { name } : {})
  }
}

async function runBeforeProfileRelaunch(
  onBeforeRelaunch?: () => void | Promise<void>
): Promise<void> {
  try {
    await onBeforeRelaunch?.()
  } catch (error) {
    console.warn(
      '[omni-profiles] Pre-relaunch cleanup failed; continuing profile switch:',
      error instanceof Error ? error.name : typeof error
    )
  }
}

type ProfileRelaunchReason = Extract<AppRelaunchReason, `profile-${string}`>

function scheduleProfileRelaunch(reason: ProfileRelaunchReason, sender: WebContents): void {
  if (!sender.isDestroyed()) {
    sender.send('app:restart-committed')
  }
  setTimeout(() => {
    relaunchApp(reason)
    // Normal quit preserves renderer scrollback, PTY teardown, stats flush and final daemon checkpoints.
    quitProcess()
  }, 150)
}

export function registerOmniProfileHandlers(
  store: Store,
  omniAccount: OmniAccountService,
  options: RegisterOmniProfileHandlersOptions = {}
): void {
  ipcMain.handle('omniProfiles:list', (): OmniProfileListResult => ({
    ...getOmniProfileListState(),
    multiProfileUi: isMultiProfileUiEnabled()
  }))

  ipcMain.handle('omniProfiles:authStatus', (): OmniProfileAuthStatus =>
    omniAccount.getAuthStatus()
  )

  // Push background invalidation; re-entering onAuthMutation would loop into the relay coordinator that just failed.
  onOmniCloudSessionInvalidated(broadcastOmniProfileAuthStatusChanged)
  broadcastTeamPolicyChanges()
  onOmniCloudSignInProgressChanged(broadcastOmniProfileSignInProgressChanged)

  ipcMain.handle(
    'omniProfiles:createLocal',
    (_event, args?: CreateLocalOmniProfileArgs): CreateLocalOmniProfileResult => {
      const result = createLocalOmniProfile(args)
      initializeNewOmniProfileState(result.profile.id, store.getSettings().telemetry)
      return result
    }
  )

  ipcMain.handle(
    'omniProfiles:switch',
    async (event, args: SwitchOmniProfileArgs): Promise<SwitchOmniProfileResult> => {
      const profileId = profileIdFromArgs(args)
      const current = getOmniProfileListState()
      if (profileId === current.activeProfileId) {
        return { status: 'already-active' }
      }

      // Flush the source profile before switching the startup index; keep its writer alive through relaunch cleanup.
      await flushActiveProfileBeforeRelaunch(store)
      setActiveOmniProfile(profileId)
      await runBeforeProfileRelaunch(options.onBeforeRelaunch)

      scheduleProfileRelaunch('profile-switch', event.sender)

      return { status: 'relaunching' }
    }
  )

  ipcMain.handle(
    'omniProfiles:transferProject',
    async (
      event,
      rawArgs: TransferOmniProfileProjectArgs
    ): Promise<TransferOmniProfileProjectResult> => {
      const args = transferProjectArgsFromUnknown(rawArgs)
      const current = getOmniProfileListState()
      if (args.targetProfileId === current.activeProfileId) {
        throw new Error('active_target_omni_profile_transfer_requires_relaunch')
      }
      if (args.mode === 'move' && args.sourceProfileId === current.activeProfileId) {
        // Finish transfer before relaunch side effects so validation failure cannot strand the app quitting.
        const result = await transferActiveProfileProject(
          args,
          getProfileUserDataPath(),
          store,
          async () => {
            await runBeforeProfileRelaunch(options.onBeforeRelaunch)
            scheduleProfileRelaunch('profile-transfer', event.sender)
          }
        )
        if (result.status === 'transferred') {
          await runBeforeProfileRelaunch(options.onBeforeRelaunch)
          try {
            setActiveOmniProfile(args.targetProfileId)
          } finally {
            // The source has already changed and its writer cannot resume.
            scheduleProfileRelaunch('profile-transfer', event.sender)
          }
          return { ...result, willRelaunch: true }
        }
        return result
      }
      if (args.sourceProfileId !== current.activeProfileId) {
        await store.flushPendingOrThrowAsync({ drainToStableGeneration: false })
        return transferOmniProfileProject(args, getProfileUserDataPath())
      }
      const maintenance = await flushActiveProfileBeforeFileMutation(store)
      try {
        return transferOmniProfileProject(args, getProfileUserDataPath())
      } finally {
        await maintenance.resume()
      }
    }
  )

  ipcMain.handle(
    'omniProfiles:findProjectProfiles',
    (_event, rawArgs: FindOmniProfileProjectsByPathArgs): FindOmniProfileProjectsByPathResult =>
      findOmniProfileProjectsByPath(
        findProjectsByPathArgsFromUnknown(rawArgs),
        getProfileUserDataPath()
      )
  )

  ipcMain.handle('omniProfiles:connectCurrent', (): Promise<ConnectCurrentOmniProfileResult> =>
    omniAccount.connect()
  )

  ipcMain.handle('omniProfiles:signInProgress', (): OmniCloudSignInProgress | null =>
    getOmniCloudSignInProgress()
  )

  ipcMain.handle('omniProfiles:cancelSignIn', (): void => cancelOmniCloudSignIn())

  ipcMain.handle(
    'omniProfiles:createCloudLinked',
    async (
      _event,
      rawArgs?: CreateCloudLinkedOmniProfileArgs
    ): Promise<CreateCloudLinkedOmniProfileResult> =>
      omniAccount.createCloudLinked(createCloudLinkedProfileArgsFromUnknown(rawArgs), (profileId) =>
        initializeNewOmniProfileState(profileId, store.getSettings().telemetry)
      )
  )

  ipcMain.handle('omniProfiles:refreshAuth', (): Promise<RefreshCurrentOmniProfileAuthResult> =>
    omniAccount.refreshAuth()
  )

  ipcMain.handle('omniProfiles:signOutCurrent', (): Promise<SignOutCurrentOmniProfileResult> =>
    omniAccount.signOut()
  )

  ipcMain.handle(
    'omniProfiles:selectOrg',
    async (_event, rawArgs: SelectOmniProfileOrgArgs): Promise<SelectOmniProfileOrgResult> =>
      omniAccount.selectOrg(orgIdFromUnknown(rawArgs))
  )

  ipcMain.handle(
    'omniProfiles:openCloudConsole',
    async (_event, rawArgs: unknown): Promise<OmniCloudConsoleOpenResult> => {
      const section =
        typeof rawArgs === 'object' && rawArgs !== null && 'section' in rawArgs
          ? rawArgs.section
          : undefined
      if (!isOmniCloudConsoleSection(section)) {
        return { status: 'failed', error: 'invalid_omni_cloud_console_section' }
      }
      return omniAccount.openConsole(section)
    }
  )

  registerOmniProfileOrgMemberHandlers()
}
