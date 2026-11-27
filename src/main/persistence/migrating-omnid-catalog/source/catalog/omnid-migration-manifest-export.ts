import { createHash, randomUUID } from 'node:crypto'

import {
  OMNID_MIGRATION_MANIFEST_VERSION,
  parseOmnidMigrationManifest
} from '../../../../../shared/omnid-migration/omnid-migration-manifest-validation'

import type {
  OmnidMigrationCatalogPayload,
  OmnidMigrationManifest
} from '../../../../../shared/omnid-migration/omnid-migration-manifest'

import {
  OMNID_MIGRATION_BLOB_KIND_CONTRACTS,
  type OmnidMigrationBlobDescriptor
} from '../../../../../shared/omnid-migration/omnid-migration-blob-transfer'

import {
  omnidMigrationAutomationRunHistoryBlob,
  serializeOmnidMigrationAutomationRunHistory,
  withOmnidMigrationAutomationRunHistory
} from '../../../../../shared/omnid-migration/omnid-migration-automation-run-history'

import type { SshTarget } from '../../../../../shared/remote-runtime/ssh/ssh-types'
import type { Store } from '../../../loading-store/store'
import { collectOmnidMigrationSourceCatalog } from './omnid-source-catalog'
import { computeOmnidMigrationManifestSha256 } from '../../../../omnid/migration/omnid-migration-manifest-digest'
import {
  IDENTITY_OMNID_MIGRATION_PATH_REWRITER,
  rewriteOmnidMigrationPayloadPaths,
  type OmnidMigrationPathRewriter
} from '../../path-rewrite/omnid-migration-path-rewrite'

import {
  OMNID_MIGRATION_MANIFEST_TOO_LARGE,
  describeOversizedOmnidMigrationPayload,
  formatKib
} from '../../../../managed-server/migration/catalog/omnid-migration-payload-capacity'

import { hasDormantState } from '../dormancy/omnid-migration-dormant-state'

export type OmnidMigrationExportStore = Pick<
  Store,
  | 'collectOmnidMigrationSourceDormantState'
  | 'getFolderWorkspaces'
  | 'getProjectGroups'
  | 'getRepos'
> & {
  /** Groups the server's record wins for: still read for row ownership, never exported. */
  serverOwnedProjectGroupIds?: ReadonlySet<string>
}

export type OmnidMigrationManifestExportOptions = {
  migrationId?: string
  now?: () => Date
  destinationEnvironmentId?: string
  onlyCatalog?: OmnidMigrationCatalogIds
  /** Maps source paths to destination paths before signing; identity for an SSH host. */
  rewrite?: OmnidMigrationPathRewriter
  /** Re-export a journal written before run history moved out of the manifest, as it was signed. */
  inlineAutomationRuns?: boolean
}

export type OmnidMigrationExportedBlob = {
  descriptor: OmnidMigrationBlobDescriptor
  bytes: Buffer
}

export type OmnidMigrationManifestExport = {
  manifest: OmnidMigrationManifest
  /** The bytes of every blob the manifest names. */
  blobs: OmnidMigrationExportedBlob[]
}

export function createOmnidMigrationManifest(
  store: OmnidMigrationExportStore,
  target: SshTarget,
  options: OmnidMigrationManifestExportOptions = {}
): OmnidMigrationManifest {
  return exportOmnidMigrationManifest(store, target, options).manifest
}

export function exportOmnidMigrationManifest(
  store: OmnidMigrationExportStore,
  target: SshTarget,
  options: OmnidMigrationManifestExportOptions = {}
): OmnidMigrationManifestExport {
  const rewrite = options.rewrite ?? IDENTITY_OMNID_MIGRATION_PATH_REWRITER
  const collected = restrictCatalog(
    collectOmnidMigrationSourceCatalog(store, target),
    options.onlyCatalog
  )
  const serverOwned = store.serverOwnedProjectGroupIds
  const sourcePayload = serverOwned
    ? {
        ...collected,
        projectGroups: collected.projectGroups.filter((group) => !serverOwned.has(group.id))
      }
    : collected
  const source = {
    sshTargetId: target.id,
    sshTargetGeneration: target.generation ?? null,
    targetLabel: target.label
  }
  const dormantState = store.collectOmnidMigrationSourceDormantState(
    source,
    sourcePayload,
    options.destinationEnvironmentId
  )
  // Select dormant state using source identities before rewriting destination paths.
  const rewritten = rewriteOmnidMigrationPayloadPaths(
    { ...sourcePayload, ...(hasDormantState(dormantState) ? { dormantState } : {}) },
    rewrite
  )
  const { payload, runHistory } = options.inlineAutomationRuns
    ? { payload: rewritten, runHistory: null }
    : moveAutomationRunsToBlob(rewritten)
  const unsigned = {
    version: OMNID_MIGRATION_MANIFEST_VERSION,
    migrationId: options.migrationId ?? randomUUID(),
    createdAt: (options.now ?? (() => new Date()))().toISOString(),
    source,
    payload,
    ...(options.destinationEnvironmentId
      ? { destinationEnvironmentId: options.destinationEnvironmentId }
      : {})
  }
  try {
    // Sign what the journal and the host read back: the parsed form (the parser keeps only the fields
    // it knows) of the JSON (a value with toJSON serializes differently), never the live objects.
    const { manifestSha256: _unsigned, ...normalized } = parseOmnidMigrationManifest({
      ...JSON.parse(JSON.stringify(unsigned)),
      manifestSha256: UNSIGNED_DIGEST
    })
    if (runHistory) {
      // Refuse here what the destination's commit would refuse, while nothing is fenced.
      withOmnidMigrationAutomationRunHistory(normalized, runHistory.bytes.toString('utf8'))
    }
    return {
      manifest: { ...normalized, manifestSha256: computeOmnidMigrationManifestSha256(normalized) },
      blobs: runHistory ? [runHistory] : []
    }
  } catch (error) {
    if (error instanceof Error && error.message === OMNID_MIGRATION_MANIFEST_TOO_LARGE) {
      throw new Error(describeOversizedOmnidMigrationPayload(payload))
    }
    throw error
  }
}

/** Run history scales with every run ever kept, so it travels beside the manifest, never in it. */
function moveAutomationRunsToBlob(payload: OmnidMigrationCatalogPayload): {
  payload: OmnidMigrationCatalogPayload
  runHistory: OmnidMigrationExportedBlob | null
} {
  if (!payload.dormantState?.automationRuns?.length) {
    return { payload, runHistory: null }
  }
  const { automationRuns, ...dormantState } = payload.dormantState
  // The JSON round trip matches what the manifest's own normalization keeps.
  const bytes = Buffer.from(
    serializeOmnidMigrationAutomationRunHistory(JSON.parse(JSON.stringify(automationRuns))),
    'utf8'
  )
  const maxBytes = OMNID_MIGRATION_BLOB_KIND_CONTRACTS['automation-run-history'].maxBytes
  if (bytes.length > maxBytes) {
    throw new Error(
      `This SSH host's automation run history is too large to move to its Omni server ` +
        `(${formatKib(bytes.length)}, limit ${formatKib(maxBytes)}). Delete automations you no ` +
        `longer need from this host's projects; their run history goes with them. Then reconnect. ` +
        `(omnid_migration_automation_run_history_too_large)`
    )
  }
  const ref = { sha256: createHash('sha256').update(bytes).digest('hex'), byteLength: bytes.length }
  return {
    payload: {
      ...payload,
      dormantState: { ...dormantState, automationRunHistory: ref }
    },
    runHistory: { descriptor: omnidMigrationAutomationRunHistoryBlob(ref), bytes }
  }
}

const UNSIGNED_DIGEST = '0'.repeat(64)

export type OmnidMigrationCatalogIds = {
  repositoryIds: ReadonlySet<string>
  folderWorkspaceIds: ReadonlySet<string>
  projectGroupIds: ReadonlySet<string>
}

export function omnidMigrationCatalogIds(
  payloads: readonly OmnidMigrationCatalogPayload[]
): OmnidMigrationCatalogIds {
  return {
    repositoryIds: new Set(payloads.flatMap((p) => p.repositories.map((row) => row.id))),
    folderWorkspaceIds: new Set(payloads.flatMap((p) => p.folderWorkspaces.map((row) => row.id))),
    projectGroupIds: new Set(payloads.flatMap((p) => p.projectGroups.map((row) => row.id)))
  }
}

function restrictCatalog(
  payload: OmnidMigrationCatalogPayload,
  ids: OmnidMigrationCatalogIds | undefined
): OmnidMigrationCatalogPayload {
  if (!ids) {
    return payload
  }
  return {
    repositories: payload.repositories.filter((row) => ids.repositoryIds.has(row.id)),
    folderWorkspaces: payload.folderWorkspaces.filter((row) => ids.folderWorkspaceIds.has(row.id)),
    projectGroups: payload.projectGroups.filter((row) => ids.projectGroupIds.has(row.id))
  }
}
