/** Read-only export preflight: catalog rows and representable dormant state can migrate; ownership, live leases and untransferred dependencies block. */
import { isLiveSshPtyLease } from '../../../shared/remote-runtime/ssh/ssh-types'
import type { Store } from '../../persistence/loading-store/store'
import type {
  OmnidMigrationBlocker,
  OmnidMigrationPreflight
} from '../../../shared/omnid-migration/omnid-migration-preflight'
import {
  createOmnidMigrationManifest,
  type OmnidMigrationExportStore
} from '../../persistence/migrating-omnid-catalog/source/catalog/omnid-migration-manifest-export'
import {
  collectTargetCatalogBlockers,
  resolveOmnidPreflightTarget
} from './ssh-target-omnid-claims'
import { collectUntransferredDependentBlockers } from './ssh-target-omnid-dependents'
import {
  preservesOmnidMigrationBridgedPanes,
  type OmnidMigrationPaneLeasePredicate
} from '../migration-source/omnid-migration-bridged-panes'

export type OmnidMigrationPreflightStore = OmnidMigrationExportStore &
  Pick<
    Store,
    'getSshTarget' | 'getSshRemotePtyLeases' | 'inspectOmnidMigrationUntransferredDependencies'
  >

/** `owner` passes the environment's own fence only when its migration journal is on disk. */
export function preflightOmnidMigrationExport(
  store: OmnidMigrationPreflightStore,
  targetId: string,
  owner?: { environmentId: string; recorded: boolean },
  /** COMPAT(legacy-relay-bridge): leases a bridged proof left running for the bridge. */
  bridgedPtyIds: readonly string[] = []
): OmnidMigrationPreflight {
  const resolved = resolveOmnidPreflightTarget(store, targetId, owner)
  if ('result' in resolved) {
    return resolved.result
  }
  const { target } = resolved
  const blockers: OmnidMigrationBlocker[] = [...collectTargetCatalogBlockers(store, target)]
  const terminalLeases = store
    .getSshRemotePtyLeases(targetId)
    .filter((lease) => isLiveSshPtyLease(lease) && !bridgedPtyIds.includes(lease.ptyId))
    .map(({ ptyId, worktreeId, tabId, leafId, state, updatedAt }) => ({
      ptyId,
      worktreeId,
      tabId,
      leafId,
      state,
      updatedAt
    }))
  if (terminalLeases.length > 0) {
    // A relay PTY cannot move to omnid; its work must finish first.
    blockers.push({
      code: 'omnid_migration_direct_ssh_terminal_leases',
      category: 'live-or-unverifiable',
      terminalLeases
    })
  }
  blockers.push(
    ...collectUntransferredDependentBlockers(store, createOmnidMigrationManifest(store, target))
  )
  return {
    targetId,
    targetLabel: target.label,
    claimable: !blockers.some(isBlockingOmnidMigrationBlocker),
    blockers
  }
}

/** Confirmed Move anyway can leave saved state, but desktop drafts that cannot be left still block. */
export function leaveBehindClearsOmnidMigrationBlockers(
  store: OmnidMigrationPreflightStore & Pick<Store, 'createOmnidMigrationLeaveBehindView'>,
  targetId: string,
  bridgedPtyIds: readonly string[] = [],
  isBridgedPaneLease?: OmnidMigrationPaneLeasePredicate
): boolean {
  const view = store.createOmnidMigrationLeaveBehindView(targetId)
  const preflight = preflightOmnidMigrationExport(
    {
      ...view,
      getSshTarget: (id) => store.getSshTarget(id),
      getSshRemotePtyLeases: (id) => store.getSshRemotePtyLeases(id)
    },
    targetId,
    undefined,
    bridgedPtyIds
  )
  const target = store.getSshTarget(targetId)
  return (
    preflight.claimable &&
    target !== undefined &&
    preservesOmnidMigrationBridgedPanes(
      createOmnidMigrationManifest(view, target).payload,
      store.getSshRemotePtyLeases(targetId),
      bridgedPtyIds,
      isBridgedPaneLease
    )
  )
}

/** Only saved state blocks: a confirmed "Move anyway" may leave it on this desktop. */
export function onlyLeavableOmnidMigrationBlockers(
  blockers: readonly OmnidMigrationBlocker[]
): boolean {
  const blocking = blockers.filter(isBlockingOmnidMigrationBlocker)
  return (
    blocking.length > 0 &&
    blocking.every((blocker) => blocker.code === 'omnid_migration_dependent_state')
  )
}

export function isBlockingOmnidMigrationBlocker(blocker: OmnidMigrationBlocker): boolean {
  return (
    blocker.category !== 'drainable-static-state' &&
    blocker.code !== 'omnid_migration_saved_port_forwards'
  )
}
