import { encodePairingOffer } from '../../../shared/remote-runtime/pairing/pairing'
import {
  getPreferredPairingOffer,
  type KnownRuntimeEnvironment
} from '../../../shared/remote-runtime/host-catalog/runtime-environments'
import { disconnectRegisteredSshTarget } from '../../ipc/ssh/ssh-session-teardown'
import type { OmnidMigrationDestinationCatalog } from '../migration/cutover/omnid-migration-cutover-coordinator'
import {
  abortRemoteOmnidMigrationCatalog,
  commitRemoteOmnidMigrationCatalog,
  readRemoteOmnidMigrationCatalogState,
  stageRemoteOmnidMigrationCatalog
} from '../migration/catalog/omnid-migration-catalog-client'
import {
  listRemoteOmnidRepositories,
  type OmnidServerRepository
} from '../migration/linking/omnid-server-repositories'
import {
  stageRemoteOmnidMigrationBlobChunk,
  stageRemoteOmnidMigrationSnapshotChunk
} from '../migration/transfers/omnid-migration-chunk-client'
import { readRemoteOmnidMigrationCapabilities } from '../migration/catalog/omnid-migration-capabilities-client'
import { abortRemoteOmnidMigrationCatalogByReference } from '../migration/catalog/omnid-migration-catalog-reference-client'
import {
  enableRemoteOmnidAutomation,
  type EnableServerAutomation
} from '../../persistence/migrating-omnid-catalog/retained-source/omnid-migration-moved-automations'
import { censusHostRelayTerminalsFor } from '../../ssh/legacy-relay/endpoints/ssh-host-relay-census-for-target'
import { isBridgeableLease } from '../../ssh/legacy-relay/bridge/legacy-relay-bridge-leases'
import type { OmnidManagedConversionArgs } from './omnid-runtime-conversion'

import {
  listRemoteOmnidFolderCatalog,
  type OmnidServerFolderCatalog
} from '../migration/linking/omnid-server-folder-workspaces'

export function omnidMigrationDestinationFor(
  environment: KnownRuntimeEnvironment
): OmnidMigrationDestinationCatalog {
  const pairingCode = encodePairingOffer(getPreferredPairingOffer(environment))
  const options = environment.runtimeId ? { expectedRuntimeId: environment.runtimeId } : {}
  return {
    readState: (manifest) => readRemoteOmnidMigrationCatalogState(pairingCode, manifest, options),
    stage: (manifest) => stageRemoteOmnidMigrationCatalog(pairingCode, manifest, options),
    commit: (manifest) => commitRemoteOmnidMigrationCatalog(pairingCode, manifest, options),
    abort: (manifest) => abortRemoteOmnidMigrationCatalog(pairingCode, manifest, options),
    abortByReference: (manifest) =>
      abortRemoteOmnidMigrationCatalogByReference(pairingCode, manifest, options),
    stageChunk: (request) => stageRemoteOmnidMigrationSnapshotChunk(pairingCode, request, options),
    readCapabilities: () => readRemoteOmnidMigrationCapabilities(pairingCode, options),
    stageBlobChunk: (request) => stageRemoteOmnidMigrationBlobChunk(pairingCode, request, options)
  }
}

export function omnidServerRepositoriesFor(
  environment: KnownRuntimeEnvironment
): Promise<OmnidServerRepository[]> {
  const pairingCode = encodePairingOffer(getPreferredPairingOffer(environment))
  return listRemoteOmnidRepositories(
    pairingCode,
    environment.runtimeId ? { expectedRuntimeId: environment.runtimeId } : {}
  )
}

export function omnidServerFolderCatalogFor(
  environment: KnownRuntimeEnvironment
): Promise<OmnidServerFolderCatalog> {
  const pairingCode = encodePairingOffer(getPreferredPairingOffer(environment))
  return listRemoteOmnidFolderCatalog(
    pairingCode,
    environment.runtimeId ? { expectedRuntimeId: environment.runtimeId } : {}
  )
}

export function omnidServerAutomationEnablerFor(
  environment: KnownRuntimeEnvironment
): EnableServerAutomation {
  const pairingCode = encodePairingOffer(getPreferredPairingOffer(environment))
  const options = environment.runtimeId ? { expectedRuntimeId: environment.runtimeId } : {}
  return (automation) => enableRemoteOmnidAutomation(pairingCode, automation, options)
}

export function conversionCollaborators(): Pick<
  OmnidManagedConversionArgs,
  | 'destinationFor'
  | 'serverRepositoriesFor'
  | 'serverFolderCatalogFor'
  | 'serverAutomationEnablerFor'
  | 'censusHost'
  | 'isBridgedPaneLease'
  | 'releaseDirectSession'
> {
  return {
    destinationFor: omnidMigrationDestinationFor,
    serverRepositoriesFor: omnidServerRepositoriesFor,
    serverFolderCatalogFor: omnidServerFolderCatalogFor,
    serverAutomationEnablerFor: omnidServerAutomationEnablerFor,
    censusHost: (target) => censusHostRelayTerminalsFor(target)(),
    isBridgedPaneLease: isBridgeableLease,
    releaseDirectSession: disconnectRegisteredSshTarget
  }
}
