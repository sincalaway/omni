import { OMNID_MIGRATION_SSH_RELAY_SOURCE_KIND } from '../../../shared/omnid-migration/omnid-migration-source-kind'
import type { SshTarget } from '../../../shared/remote-runtime/ssh/ssh-types'
import { collectOmnidMigrationSourceCatalog } from '../../persistence/migrating-omnid-catalog/source/catalog/omnid-source-catalog'
import type { Store } from '../../persistence/loading-store/store'
import { createOmnidMigrationManifest } from '../../persistence/migrating-omnid-catalog/source/catalog/omnid-migration-manifest-export'
import { IDENTITY_OMNID_MIGRATION_PATH_REWRITER } from '../../persistence/migrating-omnid-catalog/path-rewrite/omnid-migration-path-rewrite'
import type {
  OmnidMigrationSource,
  OmnidMigrationSourceCutoverPort
} from '../../managed-server/migration/cutover/omnid-migration-source'
import { assertOmnidMigrationSourceUnchanged } from './omnid-migration-source-assertions'
import {
  fenceOmnidMigrationSource,
  releaseOmnidMigrationFence,
  resolveOmnidMigrationFence
} from './omnid-migration-source-fence'
import {
  assessOmnidMigrationTerminals,
  retireProvenExitedLeases,
  type CensusHostRelayTerminals
} from './omnid-migration-terminal-gate'
import type { SshTargetOmnidClaims } from '../targets/ssh-target-omnid-claims'
import type { OmnidMigrationPreflightStore } from '../targets/ssh-target-omnid-preflight'
import type { OmnidMigrationPaneLeasePredicate } from './omnid-migration-bridged-panes'

type SshRelayCutoverDeps = {
  userDataPath: string
  store: OmnidMigrationPreflightStore
  claims: SshTargetOmnidClaims
  /** Rebuild copied stores for every check so later edits remain visible. */
  freshSource?: () => OmnidMigrationPreflightStore
  signal?: AbortSignal
}

export function sshRelayMigrationCutoverPort(
  deps: SshRelayCutoverDeps
): OmnidMigrationSourceCutoverPort {
  return {
    verifyFence: (cutover) =>
      assertOmnidMigrationSourceUnchanged(
        { userDataPath: deps.userDataPath, store: deps.freshSource?.() ?? deps.store },
        cutover
      ),
    releaseFence: (cutover) => releaseOmnidMigrationFence(deps, cutover)
  }
}

export function createSshRelayMigrationSource(
  deps: SshRelayCutoverDeps & {
    store: OmnidMigrationPreflightStore &
      Pick<Store, 'getSshRemotePtyLeases' | 'markSshRemotePtyLease'>
    target: SshTarget
    /** Every relay endpoint on the host's account; without it exit can never be proven. */
    censusHost?: CensusHostRelayTerminals | null
    isBridgedPaneLease?: OmnidMigrationPaneLeasePredicate
  }
): OmnidMigrationSource {
  const { userDataPath, store, target } = deps
  return {
    ...sshRelayMigrationCutoverPort(deps),
    kind: OMNID_MIGRATION_SSH_RELAY_SOURCE_KIND,
    journalKey: target.id,
    collectCatalog: () => collectOmnidMigrationSourceCatalog(store, target),
    exportManifest: (options = {}) =>
      createOmnidMigrationManifest(store, target, {
        ...options,
        rewrite: IDENTITY_OMNID_MIGRATION_PATH_REWRITER
      }),
    assessTerminals: () => assessOmnidMigrationTerminals(store, target.id, deps.censusHost),
    retireProvenExitedTerminals: (proof) => retireProvenExitedLeases(store, target.id, proof),
    resolveFence: () => resolveOmnidMigrationFence(userDataPath, target),
    acquireFence: (args) =>
      fenceOmnidMigrationSource({
        userDataPath,
        store,
        claims: deps.claims,
        targetId: target.id,
        isBridgedPaneLease: deps.isBridgedPaneLease,
        ...args
      })
  }
}
