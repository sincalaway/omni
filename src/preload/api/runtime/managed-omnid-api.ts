/** Managed omnid servers over SSH; desktop-only, so web clients leave it undefined. */
import { ipcRenderer } from 'electron'
import type {
  OmnidDeltaMovePreview,
  OmnidDeltaMoveResult,
  OmnidManagedCancelStopResult,
  OmnidManagedConversionResult,
  OmnidManagedDeployResult,
  OmnidManagedForgetResult,
  OmnidManagedPastLiveTerminals,
  OmnidManagedPendingMigrationRow,
  OmnidManagedRecoveryResult,
  OmnidManagedRestartResult,
  OmnidManagedStaleLockReclaimRequest,
  OmnidManagedStaleLockReclaimResult,
  OmnidManagedRollbackResult,
  OmnidManagedRuntimeStatus,
  OmnidManagedStopResult
} from '../../../shared/remote-runtime/omnid-lifecycle/omnid-managed-runtime'
import type { PublicKnownRuntimeEnvironment } from '../../../shared/remote-runtime/host-catalog/runtime-environments'
import type {
  RuntimeSshAccessLinkRequest,
  RuntimeSshAccessUnlinkRequest
} from '../../../shared/remote-runtime/host-catalog/runtime-ssh-access'

export type ManagedOmnidPreloadApi = {
  deploy: (args: {
    name: string
    sshTargetId: string
    force?: boolean
  }) => Promise<OmnidManagedDeployResult>
  getStatus: (args: { selector: string }) => Promise<OmnidManagedRuntimeStatus>
  update: (args: {
    selector: string
    force?: boolean
    pastLiveTerminals?: OmnidManagedPastLiveTerminals
  }) => Promise<OmnidManagedDeployResult>
  rollback: (args: { selector: string }) => Promise<OmnidManagedRollbackResult>
  recover: (args: {
    selector: string
    /** Restore the snapshot over state a rejected build changed; see OMNID_RECOVERY_CHANGED_STATE_CODE. */
    acceptChangedState?: boolean
  }) => Promise<OmnidManagedRecoveryResult>
  /** Restarts from this client's SSH session; refused while terminals run. */
  restart: (args: { selector: string }) => Promise<OmnidManagedRestartResult>
  /** Without `yes`, only reports whether the host's instance lock may be cleared. */
  reclaimStaleLock: (
    args: { selector: string } & OmnidManagedStaleLockReclaimRequest
  ) => Promise<OmnidManagedStaleLockReclaimResult>
  stop: (args: { selector: string }) => Promise<OmnidManagedStopResult>
  cancelStop: (args: { selector: string }) => Promise<OmnidManagedCancelStopResult>
  forget: (args: { selector: string }) => Promise<OmnidManagedForgetResult>
  linkSshAccess: (args: RuntimeSshAccessLinkRequest) => Promise<PublicKnownRuntimeEnvironment>
  unlinkSshAccess: (args: RuntimeSshAccessUnlinkRequest) => Promise<PublicKnownRuntimeEnvironment>
  convertSshHost: (args: {
    sshTargetId: string
    name: string
  }) => Promise<OmnidManagedConversionResult>
  listPendingMigrations: () => Promise<OmnidManagedPendingMigrationRow[]>
  previewDeltaMove: (args: { sshTargetId: string }) => Promise<OmnidDeltaMovePreview>
  moveDelta: (args: { sshTargetId: string }) => Promise<OmnidDeltaMoveResult>
  keepServerVersion: (args: { sshTargetId: string }) => Promise<void>
  /** "Move anyway": the next connect leaves what can't move on this desktop. */
  allowMoveLeavingBehind: (args: { sshTargetId: string }) => Promise<void>
}

export const managedOmnidApi: ManagedOmnidPreloadApi = {
  deploy: (args) => ipcRenderer.invoke('runtimeEnvironments:deployOmnid', args),
  getStatus: (args) => ipcRenderer.invoke('runtimeEnvironments:getOmnidStatus', args),
  update: (args) => ipcRenderer.invoke('runtimeEnvironments:updateOmnid', args),
  rollback: (args) => ipcRenderer.invoke('runtimeEnvironments:rollbackOmnid', args),
  recover: (args) => ipcRenderer.invoke('runtimeEnvironments:recoverOmnid', args),
  restart: (args) => ipcRenderer.invoke('runtimeEnvironments:restartOmnid', args),
  reclaimStaleLock: (args) => ipcRenderer.invoke('runtimeEnvironments:reclaimOmnidStaleLock', args),
  stop: (args) => ipcRenderer.invoke('runtimeEnvironments:stopOmnid', args),
  cancelStop: (args) => ipcRenderer.invoke('runtimeEnvironments:cancelOmnidStop', args),
  forget: (args) => ipcRenderer.invoke('runtimeEnvironments:forgetOmnid', args),
  linkSshAccess: (args) => ipcRenderer.invoke('runtimeEnvironments:linkSshAccess', args),
  unlinkSshAccess: (args) => ipcRenderer.invoke('runtimeEnvironments:unlinkSshAccess', args),
  convertSshHost: (args) =>
    ipcRenderer.invoke('runtimeEnvironments:convertSshHostToManagedOmnid', args),
  listPendingMigrations: () => ipcRenderer.invoke('runtimeEnvironments:listPendingOmnidMigrations'),
  previewDeltaMove: (args) => ipcRenderer.invoke('runtimeEnvironments:previewOmnidDeltaMove', args),
  moveDelta: (args) => ipcRenderer.invoke('runtimeEnvironments:moveOmnidDelta', args),
  keepServerVersion: (args) =>
    ipcRenderer.invoke('runtimeEnvironments:keepOmnidServerVersion', args),
  allowMoveLeavingBehind: (args) =>
    ipcRenderer.invoke('runtimeEnvironments:allowOmnidMoveLeavingBehind', args)
}
