import { vi, type Mock } from 'vitest'
import type {
  OmnidMigrationCatalogState,
  OmnidMigrationManifest
} from '../../../../../shared/omnid-migration/omnid-migration-manifest'
import { parseOmnidMigrationManifest } from '../../../../../shared/omnid-migration/omnid-migration-manifest-validation'
import { advertisedOmnidMigrationDestinationCapabilities } from '../../../../omnid/migration/omnid-migration-destination-capabilities'
import { assertOmnidMigrationManifestDigest } from '../../../../omnid/migration/omnid-migration-manifest-digest'
import type { Store } from '../../../../persistence/loading-store/store'
import type { OmnidMigrationDestinationCatalog } from '../omnid-migration-cutover-coordinator'

type Catalog = OmnidMigrationDestinationCatalog

export type FakeOmnidMigrationDestination = { commits: number } & {
  [Method in keyof Catalog]: Mock<Catalog[Method]>
}

/** Model idempotent stage and receipt-keyed commit with separate catalog state for each migration, including later deltas. */
export function fakeOmnidMigrationDestination(): FakeOmnidMigrationDestination {
  const states = new Map<string, 'absent' | 'staged' | 'committed'>()
  const stateOf = (manifest: Pick<OmnidMigrationManifest, 'migrationId'>) =>
    states.get(manifest.migrationId) ?? 'absent'
  const view = (manifest: OmnidMigrationManifest): OmnidMigrationCatalogState => {
    const state = stateOf(manifest)
    const base = { migrationId: manifest.migrationId, manifestSha256: manifest.manifestSha256 }
    if (state === 'committed') {
      return {
        ...base,
        state,
        receipt: {
          version: 1,
          migrationId: manifest.migrationId,
          manifestSha256: manifest.manifestSha256,
          source: manifest.source,
          importedAt: '2026-10-01T00:00:00.000Z',
          repositoryIds: [],
          projectGroupIds: [],
          folderWorkspaceIds: []
        }
      }
    }
    return state === 'staged'
      ? { ...base, state, stagedAt: '2026-10-01T00:00:00.000Z', snapshotUploads: [] }
      : { ...base, state }
  }
  const destination: FakeOmnidMigrationDestination = {
    commits: 0,
    readState: vi.fn<Catalog['readState']>(async (manifest: OmnidMigrationManifest) =>
      view(manifest)
    ),
    stage: vi.fn<Catalog['stage']>(async (manifest: OmnidMigrationManifest) => {
      if (stateOf(manifest) === 'absent') {
        states.set(manifest.migrationId, 'staged')
      }
      return view(manifest)
    }),
    commit: vi.fn<Catalog['commit']>(async (manifest: OmnidMigrationManifest) => {
      if (stateOf(manifest) === 'staged') {
        states.set(manifest.migrationId, 'committed')
        destination.commits += 1
      }
      return view(manifest)
    }),
    abort: vi.fn<Catalog['abort']>(async (manifest: OmnidMigrationManifest) => {
      const aborted = stateOf(manifest) === 'staged'
      if (aborted) {
        states.set(manifest.migrationId, 'absent')
      }
      return { ...view(manifest), aborted, ...(aborted ? {} : { durableAbsent: true as const }) }
    }),
    abortByReference: vi.fn<Catalog['abortByReference']>(async (manifest) => {
      const identity = {
        migrationId: manifest.migrationId,
        manifestSha256: manifest.manifestSha256
      }
      if (stateOf(manifest) === 'committed') {
        return { ...identity, state: 'committed', aborted: false }
      }
      const aborted = stateOf(manifest) === 'staged'
      states.delete(manifest.migrationId)
      return { ...identity, state: 'absent', aborted, durableAbsent: true }
    }),
    stageChunk: vi.fn<Catalog['stageChunk']>(),
    readCapabilities: vi.fn<Catalog['readCapabilities']>(async () => []),
    stageBlobChunk: vi.fn<Catalog['stageBlobChunk']>()
  }
  return destination
}

/** A host server's real import, behind manifests sent as the RPC handler receives them. */
export function storeBackedOmnidMigrationDestination(server: Store): Catalog {
  const sent = (manifest: OmnidMigrationManifest): OmnidMigrationManifest => {
    const raw = JSON.parse(JSON.stringify(manifest))
    assertOmnidMigrationManifestDigest(raw)
    return parseOmnidMigrationManifest(raw)
  }
  return {
    readState: async (manifest) => server.getOmnidMigrationCatalogState(sent(manifest)),
    stage: async (manifest) => server.stageOmnidMigrationCatalog(sent(manifest)),
    commit: async (manifest) => server.commitStagedOmnidMigrationCatalog(sent(manifest)),
    abort: async (manifest) => {
      const result = server.abortStagedOmnidMigrationCatalog(sent(manifest))
      return result.aborted ? result : { ...result, durableAbsent: true as const }
    },
    abortByReference: async (reference) =>
      server.abortStagedOmnidMigrationCatalogByReference(reference),
    stageChunk: async (request) => server.stageOmnidMigrationSnapshotChunk(request),
    readCapabilities: async () => advertisedOmnidMigrationDestinationCapabilities(),
    stageBlobChunk: async (request) => server.stageOmnidMigrationBlobChunk(request)
  }
}
