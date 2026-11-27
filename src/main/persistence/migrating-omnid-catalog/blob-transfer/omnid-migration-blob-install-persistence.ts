import { OMNID_MIGRATION_BLOB_KIND_CONTRACTS } from '../../../../shared/omnid-migration/omnid-migration-blob-transfer'
import type { OmnidMigrationManifest } from '../../../../shared/omnid-migration/omnid-migration-manifest'
import type { PersistedState } from '../../../../shared/omni-profiles/persisted-state-types'
import { parsePaneKey } from '../../../../shared/workspace-layout/stable-pane-id'
import { getDaemonHistoryDir } from '../../../daemon/launch/daemon-launch-paths'
import { getHistoryRoot } from '../../../pty/history/terminal-history-paths'
import type { StoreRuntimeState } from '../../loading-store/store-runtime-state'
import {
  findOmnidMigrationImportReceipt,
  isOmnidMigrationCommitDurable
} from '../catalog-commit/omnid-catalog-receipt-ledger'
import { installOmnidMigrationReceivedBlobs } from './omnid-migration-blob-installers'
import { listOmnidMigrationReceivedBlobNames } from './omnid-migration-blob-staging'
import type { OmnidMigrationRequestIdentity } from './omnid-migration-staged-file'

type OmnidMigrationBlobInstallRuntime = Pick<
  StoreRuntimeState,
  | 'state'
  | 'omnidMigrationBlobRoot'
  | 'omnidTerminalRestoreHints'
  | 'paneShellPath'
  | 'deferredShellHistoryWorktreeIds'
  | 'writeGeneration'
  | 'lastDurableWriteGeneration'
  | 'omnidMigrationCommitWriteGenerations'
>

type ClockOptions = { now?: () => Date }
type InstallOptions = ClockOptions & {
  /** Defer history installation while shells run in its worktree. */
  worktreeHasLiveShells?: (worktreeId: string) => boolean
}

const omnidMigrationBlobInstallContext = Symbol('OmnidMigrationBlobInstallPersistence')
type OmnidMigrationBlobInstallContext = {
  runtime: OmnidMigrationBlobInstallRuntime
}

export class OmnidMigrationBlobInstallPersistence {
  readonly [omnidMigrationBlobInstallContext]: OmnidMigrationBlobInstallContext

  constructor(runtime: OmnidMigrationBlobInstallRuntime) {
    this[omnidMigrationBlobInstallContext] = { runtime }
  }

  /** Wait for durable commit or a restart could lose both the catalog and its consumed blobs. */
  installOmnidMigrationReceivedBlobs(
    manifest: OmnidMigrationManifest,
    options: InstallOptions = {}
  ): void {
    const receipt = findOmnidMigrationImportReceipt(
      this[omnidMigrationBlobInstallContext].runtime.state,
      manifest
    )
    if (receipt?.manifestSha256 !== manifest.manifestSha256) {
      return
    }
    installCommitted(this[omnidMigrationBlobInstallContext].runtime, manifest, options)
  }

  /** Recover interrupted installs; disk-loaded receipts already prove durability. */
  installPendingOmnidMigrationReceivedBlobs(options: InstallOptions = {}): void {
    const { runtime } = this[omnidMigrationBlobInstallContext]
    for (const receipt of [
      ...(runtime.state.omnidMigrationImportReceipts ?? []),
      ...(runtime.state.omnidMigrationEvictedReceipts ?? [])
    ]) {
      try {
        installCommitted(runtime, receipt, options)
      } catch (error) {
        console.error(
          `[omnid-migration] installing received blobs for ${receipt.migrationId} failed:`,
          error
        )
      }
    }
  }

  /** Only the runtime installs pending shell history. */
  hasPendingOmnidMigrationShellHistory(): boolean {
    const { runtime } = this[omnidMigrationBlobInstallContext]
    return [
      ...(runtime.state.omnidMigrationImportReceipts ?? []),
      ...(runtime.state.omnidMigrationEvictedReceipts ?? [])
    ].some((receipt) =>
      listOmnidMigrationReceivedBlobNames(
        runtime.omnidMigrationBlobRoot,
        receipt,
        'shell-history'
      ).some((key) => OMNID_MIGRATION_BLOB_KIND_CONTRACTS['shell-history'].key.test(key))
    )
  }

  installDeferredOmnidMigrationShellHistory(
    worktreeId: string,
    options: InstallOptions = {}
  ): void {
    const { runtime } = this[omnidMigrationBlobInstallContext]
    if (runtime.deferredShellHistoryWorktreeIds.has(worktreeId)) {
      this.installPendingOmnidMigrationReceivedBlobs(options)
    }
  }

  /** Read without consuming. */
  peekOmnidMigrationTerminalRestoreHint(
    paneKey: string,
    worktreeId: string,
    options: ClockOptions = {}
  ): string | null {
    return this[omnidMigrationBlobInstallContext].runtime.omnidTerminalRestoreHints.peek(
      paneKey,
      worktreeId,
      clock(options)
    )
  }

  /** Consume after spawn, even if it used a different cwd. */
  consumeOmnidMigrationTerminalRestoreHint(paneKey: string, options: ClockOptions = {}): void {
    this[omnidMigrationBlobInstallContext].runtime.omnidTerminalRestoreHints.consume(
      paneKey,
      clock(options)
    )
  }
}

function installCommitted(
  runtime: OmnidMigrationBlobInstallRuntime,
  migration: OmnidMigrationRequestIdentity,
  options: InstallOptions
): void {
  if (!isOmnidMigrationCommitDurable(runtime, migration)) {
    return
  }
  installOmnidMigrationReceivedBlobs({
    migration,
    root: runtime.omnidMigrationBlobRoot,
    terminalRestoreHints: runtime.omnidTerminalRestoreHints,
    shellHistoryRoot: getHistoryRoot(),
    terminalHistoryRoot: getDaemonHistoryDir(),
    paneShellPath: () => runtime.paneShellPath(runtime.state.settings?.terminalDefaultShell),
    worktreeHasLiveShells: options.worktreeHasLiveShells,
    deferredShellHistoryWorktreeIds: runtime.deferredShellHistoryWorktreeIds,
    paneWorktreeId: (paneKey) => findPaneWorktreeId(runtime.state, paneKey),
    workspacePath: (worktreeId) => findWorkspacePath(runtime.state, worktreeId),
    now: clock(options)
  })
}

function clock(options: ClockOptions): number {
  return (options.now ?? (() => new Date()))().getTime()
}

// A git worktree id carries its path; a folder workspace's is on its record.
function findWorkspacePath(state: PersistedState, worktreeId: string): string | null {
  const separator = worktreeId.indexOf('::')
  if (separator > 0) {
    return worktreeId.slice(separator + 2) || null
  }
  return state.folderWorkspaces.find((folder) => folder.id === worktreeId)?.folderPath ?? null
}

// The commit merged the moved session in with its worktree ids unchanged.
function findPaneWorktreeId(state: PersistedState, paneKey: string): string | null {
  const tabId = parsePaneKey(paneKey)?.tabId
  if (!tabId) {
    return null
  }
  const sessions = [state.workspaceSession, ...Object.values(state.workspaceSessionsByHostId ?? {})]
  for (const session of sessions) {
    for (const [worktreeId, tabs] of Object.entries(session?.tabsByWorktree ?? {})) {
      if (tabs.some((tab) => tab.id === tabId)) {
        return worktreeId
      }
    }
  }
  return null
}
