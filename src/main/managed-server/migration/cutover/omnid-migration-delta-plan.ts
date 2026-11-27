/** Subtract earlier migrations' currently retained rows/state; export only additions. Never merge overlapping old source copies over server-owned state. */
import type {
  OmnidDeltaMovePreview,
  OmnidDeltaMoveRow
} from '../../../../shared/remote-runtime/omnid-lifecycle/omnid-managed-runtime'
import type {
  OmnidMigrationCatalogPayload,
  OmnidMigrationManifest
} from '../../../../shared/omnid-migration/omnid-migration-manifest'
import {
  isRetainedOmnidMigrationSourceCutover,
  type OmnidMigrationSourceCutover
} from '../../../../shared/omnid-migration/omnid-migration-source-cutover'

import type { SshTarget } from '../../../../shared/remote-runtime/ssh/ssh-types'
import type { Store } from '../../../persistence/loading-store/store'
import { collectOmnidMigrationSourceCatalog } from '../../../persistence/migrating-omnid-catalog/source/catalog/omnid-source-catalog'
import { listOmnidMigrationCutoverChainForTarget } from '../../../persistence/migrating-omnid-catalog/cutover-journals/omnid-migration-cutover-journal'
import {
  createOmnidMigrationManifest,
  omnidMigrationCatalogIds,
  type OmnidMigrationCatalogIds
} from '../../../persistence/migrating-omnid-catalog/source/catalog/omnid-migration-manifest-export'
import type { OmnidMigrationSnapshotSource } from '../transfers/omnid-migration-snapshot-coordinator'
import { collectUntransferredDependentBlockers } from '../../../ssh/targets/ssh-target-omnid-dependents'
import type { OmnidMigrationPreflightStore } from '../../../ssh/targets/ssh-target-omnid-preflight'

export type OmnidDeltaSourceStore = OmnidMigrationPreflightStore & OmnidMigrationSnapshotSource

export function unfinishedOmnidDelta(
  chain: readonly OmnidMigrationSourceCutover[]
): OmnidMigrationSourceCutover | null {
  const head = chain.at(-1)
  return head?.supersedesMigrationId &&
    head.phase !== 'source-retired' &&
    !isRetainedOmnidMigrationSourceCutover(head)
    ? head
    : null
}

export function committedOmnidMigrationChain(
  chain: readonly OmnidMigrationSourceCutover[]
): OmnidMigrationSourceCutover[] {
  return (unfinishedOmnidDelta(chain) ? chain.slice(0, -1) : chain).filter(
    (cutover) => cutover.phase === 'destination-committed' || cutover.phase === 'source-retired'
  )
}

export function omnidDeltaSourceStore(
  store: Store,
  target: SshTarget,
  moved: readonly OmnidMigrationSourceCutover[],
  /** Older interrupted deltas may still include server-owned groups. */
  journaled?: OmnidMigrationManifest
): OmnidDeltaSourceStore {
  const ids = omnidMigrationCatalogIds(moved.map((cutover) => cutover.manifest.payload))
  // Never move projects/groups already owned through earlier links.
  const linked = moved.flatMap((cutover) => cutover.linkedRepositoryIds ?? [])
  const linkedGroups = moved.flatMap((cutover) => cutover.linkedProjectGroupIds ?? [])
  const linkedFolders = moved.flatMap((cutover) => cutover.linkedFolderWorkspaceIds ?? [])
  // New rows reference server-owned groups; exporting retained copies could overwrite newer server edits.
  const serverGroups = new Set([...ids.projectGroupIds, ...linkedGroups])
  const exported = new Set(journaled?.payload.projectGroups.map((group) => group.id))
  return omnidSourceStoreWithout(
    store,
    target,
    {
      ...ids,
      repositoryIds: new Set([...ids.repositoryIds, ...linked]),
      folderWorkspaceIds: new Set([...ids.folderWorkspaceIds, ...linkedFolders]),
      projectGroupIds: serverGroups
    },
    moved.at(-1)?.destinationEnvironmentId,
    new Set([...serverGroups].filter((id) => !exported.has(id)))
  )
}

export function omnidSourceStoreWithout(
  store: Store,
  target: SshTarget,
  owned: OmnidMigrationCatalogIds,
  destinationEnvironmentId: string | undefined,
  /** Groups the server's record wins for: never exported, even while a moving row sits in one. */
  serverGroupIds: ReadonlySet<string> = new Set()
): OmnidDeltaSourceStore {
  const ownedNow = createOmnidMigrationManifest(store, target, {
    destinationEnvironmentId,
    onlyCatalog: owned
  })
  const view = store.createOmnidMigrationDeltaView(ownedNow)
  return {
    ...view,
    serverOwnedProjectGroupIds: serverGroupIds,
    getSshTarget: (id) => store.getSshTarget(id),
    getSshRemotePtyLeases: (id) => store.getSshRemotePtyLeases(id),
    readOmnidMigrationSourceSnapshotChunk: (...args) =>
      store.readOmnidMigrationSourceSnapshotChunk(...args)
  }
}

export type OmnidDeltaMovePlan = OmnidDeltaMovePreview & {
  manifest: OmnidMigrationManifest
  moved: OmnidMigrationSourceCutover[]
  head: OmnidMigrationSourceCutover
  resumes: OmnidMigrationSourceCutover | null
  source: OmnidDeltaSourceStore
}

export function planOmnidDeltaMove(
  userDataPath: string,
  store: Store,
  target: SshTarget,
  options: { migrationId?: string; now?: () => Date } = {}
): OmnidDeltaMovePlan {
  const environmentId = target.omnidFence?.environmentId
  if (!environmentId || !target.omnidFence?.sourceChangedAt) {
    throw new Error('omnid_delta_not_changed')
  }
  const chain = listOmnidMigrationCutoverChainForTarget(userDataPath, target.id)
  const resumes = unfinishedOmnidDelta(chain)
  const moved = committedOmnidMigrationChain(chain)
  const head = chain.at(resumes ? -2 : -1)
  if (
    !head ||
    !isRetainedOmnidMigrationSourceCutover(head) ||
    moved.at(-1)?.migrationId !== head.migrationId
  ) {
    throw new Error('omnid_delta_no_retained_migration')
  }
  const source = omnidDeltaSourceStore(store, target, moved, resumes?.manifest)
  const manifest =
    resumes?.manifest ??
    createOmnidMigrationManifest(source, target, {
      migrationId: options.migrationId,
      now: options.now,
      destinationEnvironmentId: environmentId
    })
  const current = collectOmnidMigrationSourceCatalog(store, target)
  return {
    sshTargetId: target.id,
    environmentId,
    added: catalogRows(manifest.payload),
    notReflected: notReflected(
      current,
      moved.map((cutover) => cutover.manifest.payload)
    ),
    blockers: collectUntransferredDependentBlockers(source, manifest),
    manifest,
    moved,
    head,
    resumes,
    source
  }
}

function catalogRows(catalog: OmnidMigrationCatalogPayload): OmnidDeltaMoveRow[] {
  return [
    ...catalog.repositories.map((row) => ({
      kind: 'repository' as const,
      id: row.id,
      label: row.displayName
    })),
    ...catalog.folderWorkspaces.map((row) => ({
      kind: 'folder-workspace' as const,
      id: row.id,
      label: row.name
    })),
    ...catalog.projectGroups.map((row) => ({
      kind: 'project-group' as const,
      id: row.id,
      label: row.name
    }))
  ]
}

/** Rows earlier migrations moved that an older build has since changed or removed. */
function notReflected(
  current: OmnidMigrationCatalogPayload,
  movedPayloads: readonly OmnidMigrationCatalogPayload[]
): OmnidDeltaMovePreview['notReflected'] {
  const latestMoved = new Map<string, { row: OmnidDeltaMoveRow; identity: string }>()
  for (const payload of movedPayloads) {
    for (const row of catalogRows(payload)) {
      latestMoved.set(`${row.kind}:${row.id}`, { row, identity: identityOf(payload, row) })
    }
  }
  const currentByKey = new Map(
    catalogRows(current).map((row) => [`${row.kind}:${row.id}`, identityOf(current, row)])
  )
  const edited: OmnidDeltaMoveRow[] = []
  const removed: OmnidDeltaMoveRow[] = []
  for (const [key, moved] of latestMoved) {
    const identity = currentByKey.get(key)
    if (identity === undefined) {
      removed.push(moved.row)
    } else if (identity !== moved.identity) {
      edited.push(moved.row)
    }
  }
  return { edited, removed }
}

function identityOf(catalog: OmnidMigrationCatalogPayload, row: OmnidDeltaMoveRow): string {
  switch (row.kind) {
    case 'repository': {
      const repo = catalog.repositories.find((entry) => entry.id === row.id)
      return `${repo?.path}\0${repo?.displayName}`
    }
    case 'folder-workspace': {
      const folder = catalog.folderWorkspaces.find((entry) => entry.id === row.id)
      return `${folder?.folderPath}\0${folder?.name}`
    }
    case 'project-group':
      return catalog.projectGroups.find((entry) => entry.id === row.id)?.name ?? ''
  }
}
