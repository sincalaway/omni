// Validate blob contents before commit; install only advertised kinds after durable commit.
import { servesWslMovedPaneHistory } from '../../../omnid/migration/omnid-migration-wsl-destination'
import { readFileSync, rmSync } from 'node:fs'
import { dirname } from 'node:path'
import type { OmnidMigrationBlobKind } from '../../../../shared/omnid-migration/omnid-migration-blob-transfer'
import type { OmnidMigrationManifest } from '../../../../shared/omnid-migration/omnid-migration-manifest'
import {
  OMNID_MIGRATION_TERMINAL_RESTORE_HINTS_KEY,
  parseOmnidMigrationTerminalRestoreHintsText,
  type OmnidMigrationTerminalRestoreHint
} from '../../../../shared/omnid-migration/omnid-migration-terminal-restore-hints'
import { syncDirectoryDurablySync } from '../../../filesystem/durable-file-write'
import {
  getOmnidMigrationReceivedBlobPath,
  stagedOmnidMigrationBlobFiles
} from './omnid-migration-blob-staging'
import {
  omnidMigrationStagingKey,
  type OmnidMigrationRequestIdentity
} from './omnid-migration-staged-file'
import {
  assertOmnidMigrationShellHistoryValid,
  installOmnidMigrationShellHistory
} from '../terminal-history/omnid-shell-history-installer'
import {
  assertOmnidMigrationTerminalHistoryValid,
  installOmnidMigrationTerminalHistory
} from '../terminal-history/omnid-terminal-history-installer'
import type {
  OmnidTerminalRestoreHintPlacement,
  OmnidTerminalRestoreHintStore
} from '../terminal-history/omnid-terminal-restore-hint-store'

type OmnidMigrationStagedBlobFile = {
  key: string
  path: string
  manifest: OmnidMigrationManifest
}

type OmnidMigrationBlobContentCheck = (file: OmnidMigrationStagedBlobFile) => void

const UTF8 = new TextDecoder('utf-8', { fatal: true })

const BLOB_CONTENT_CHECKS: Partial<Record<OmnidMigrationBlobKind, OmnidMigrationBlobContentCheck>> =
  {
    'terminal-restore-hints': ({ path }) => {
      parseOmnidMigrationTerminalRestoreHintsText(decodeUtf8(readFileSync(path)))
    },
    'shell-history': ({ key, path, manifest }) => {
      assertOmnidMigrationShellHistoryValid(key, path, manifest.payload)
    },
    'terminal-history': ({ key, path, manifest }) => {
      assertOmnidMigrationTerminalHistoryValid(key, path, manifest)
    }
  }

/** Reject malformed content before commit while the source still owns everything. */
export function assertOmnidMigrationBlobContentsValid(
  manifest: OmnidMigrationManifest,
  root: string
): void {
  for (const { descriptor, path } of stagedOmnidMigrationBlobFiles(manifest, root)) {
    const check = BLOB_CONTENT_CHECKS[descriptor.blobKind]
    if (!check) {
      continue
    }
    try {
      check({ key: descriptor.key, path, manifest })
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error)
      throw new Error(`omnid_migration_blob_content_invalid:${descriptor.blobKind}:${reason}`)
    }
  }
}

export type OmnidMigrationBlobInstall = {
  migration: OmnidMigrationRequestIdentity
  root: string
  terminalRestoreHints: OmnidTerminalRestoreHintStore
  /** This host's getHistoryRoot(). */
  shellHistoryRoot: string
  /** This host's `getDaemonHistoryDir()`, where its terminals' checkpoints live. */
  terminalHistoryRoot: string
  /** The shell binary a new pane on this host would actually run. */
  paneShellPath: () => string
  /** Defer without runtime evidence: shells surviving a restart could overwrite installed history. */
  worktreeHasLiveShells?: (worktreeId: string) => boolean
  deferredShellHistoryWorktreeIds: Set<string>
  paneWorktreeId: (paneKey: string) => string | null
  /** The workspace's folder on this host, or null when it is not here. */
  workspacePath: (worktreeId: string) => string | null
  now: number
}

/** Retain failed blobs for retry; installed-migration markers prevent consumed hints from reviving. */
export function installOmnidMigrationReceivedBlobs(install: OmnidMigrationBlobInstall): void {
  let firstError: unknown = null
  // Keep failures independent so other blob kinds can still install.
  for (const installKind of [
    installTerminalRestoreHints,
    installShellHistory,
    installTerminalHistory,
    removeImportedAutomationRunHistory
  ]) {
    try {
      installKind(install)
    } catch (error) {
      firstError ??= error
    }
  }
  if (firstError !== null) {
    throw firstError
  }
}

// The durable commit already holds these runs; the blob only served that commit.
function removeImportedAutomationRunHistory(install: OmnidMigrationBlobInstall): void {
  rmSync(
    getOmnidMigrationReceivedBlobPath(install.root, install.migration, {
      blobKind: 'automation-run-history',
      key: 'migration'
    }),
    { force: true }
  )
}

function installTerminalHistory(install: OmnidMigrationBlobInstall): void {
  // Only a WSL host advertises terminal history, so no other destination should hold any.
  if (!servesWslMovedPaneHistory()) {
    return
  }
  installOmnidMigrationTerminalHistory({
    migration: install.migration,
    root: install.root,
    historyRoot: install.terminalHistoryRoot,
    paneWorktreeId: install.paneWorktreeId,
    workspacePath: install.workspacePath,
    now: install.now
  })
}

function installShellHistory(install: OmnidMigrationBlobInstall): void {
  if (!install.worktreeHasLiveShells) {
    return
  }
  installOmnidMigrationShellHistory({
    migration: install.migration,
    root: install.root,
    historyRoot: install.shellHistoryRoot,
    paneShellPath: install.paneShellPath,
    worktreeHasLiveShells: install.worktreeHasLiveShells,
    deferredWorktreeIds: install.deferredShellHistoryWorktreeIds,
    now: install.now
  })
}

function installTerminalRestoreHints(install: OmnidMigrationBlobInstall): void {
  const path = getOmnidMigrationReceivedBlobPath(install.root, install.migration, {
    blobKind: 'terminal-restore-hints',
    key: OMNID_MIGRATION_TERMINAL_RESTORE_HINTS_KEY
  })
  let bytes: Buffer
  try {
    bytes = readFileSync(path)
  } catch {
    return
  }
  const migrationKey = omnidMigrationStagingKey(install.migration)
  if (!install.terminalRestoreHints.hasInstalledMigration(migrationKey)) {
    try {
      const document = parseOmnidMigrationTerminalRestoreHintsText(decodeUtf8(bytes))
      install.terminalRestoreHints.install(
        { migrationKey, migrationId: install.migration.migrationId },
        placeHints(document.hints, install.paneWorktreeId),
        install.now
      )
    } catch (error) {
      if (!isHintFormatError(error)) {
        throw error
      }
      // Pre-commit validation passed; damaged hints can only fall back to the default folder now.
      console.error(
        `[omnid-migration] dropped unreadable terminal restore hints for ${install.migration.migrationId}:`,
        error
      )
    }
  }
  rmSync(path, { force: true })
  syncDirectoryDurablySync(dirname(path))
}

// Drop hints whose panes have no worktree on this host.
function placeHints(
  hints: readonly OmnidMigrationTerminalRestoreHint[],
  paneWorktreeId: (paneKey: string) => string | null
): OmnidTerminalRestoreHintPlacement[] {
  return hints.flatMap((hint) => {
    const worktreeId = paneWorktreeId(hint.paneKey)
    return worktreeId ? [{ ...hint, worktreeId }] : []
  })
}

function decodeUtf8(bytes: Buffer): string {
  try {
    return UTF8.decode(bytes)
  } catch {
    throw new Error('omnid_migration_terminal_restore_hints_not_utf8')
  }
}

function isHintFormatError(error: unknown): boolean {
  return error instanceof Error && error.message.startsWith('omnid_migration_terminal_restore_')
}
