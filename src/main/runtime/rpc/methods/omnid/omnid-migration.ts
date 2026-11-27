import type { z } from 'zod'
import {
  OmnidMigrationCatalogParams,
  OmnidMigrationCatalogReferenceParams,
  OmnidMigrationCommitCatalogParams
} from '../../../../../shared/rpc-contract/host-management/omnid-migration-params'
import { parseOmnidMigrationManifest } from '../../../../../shared/omnid-migration/omnid-migration-manifest-validation'
import { OmnidMigrationSnapshotChunkRequestSchema } from '../../../../../shared/omnid-migration/omnid-migration-scrollback'
import { OmnidMigrationBlobChunkRequestSchema } from '../../../../../shared/omnid-migration/omnid-migration-blob-transfer'
import { assertOmnidMigrationManifestDigest } from '../../../../omnid/migration/omnid-migration-manifest-digest'
import { assertOmnidMigrationSourceServedHere } from '../../../../omnid/migration/omnid-migration-wsl-destination'
import { defineMethod, type RpcContext } from '../../core'

export const OMNID_MIGRATION_METHODS = [
  defineMethod({
    name: 'omnid.migration.stageCatalog',
    permission: 'host-admin',
    params: OmnidMigrationCatalogParams,
    handler: async (params, context) => {
      requireMigrationRuntimeClient(context)
      return context.runtime.stageOmnidMigrationCatalog(migrationManifest(params), {
        signal: context.signal
      })
    }
  }),
  defineMethod({
    name: 'omnid.migration.commitCatalog',
    permission: 'host-admin',
    params: OmnidMigrationCommitCatalogParams,
    handler: async (params, context) => {
      requireMigrationRuntimeClient(context)
      return context.runtime.commitStagedOmnidMigrationCatalog(migrationManifest(params), {
        signal: context.signal,
        ...(params.expectedBlobs ? { expectedBlobs: params.expectedBlobs } : {})
      })
    }
  }),
  defineMethod({
    name: 'omnid.migration.stageSnapshotChunk',
    permission: 'host-admin',
    params: OmnidMigrationSnapshotChunkRequestSchema,
    handler: async (params, context) => {
      requireMigrationRuntimeClient(context)
      return context.runtime.stageOmnidMigrationSnapshotChunk(params)
    }
  }),
  // A separate method, not a field on stageSnapshotChunk: an older host would strip the field and
  // stage the bytes as a snapshot.
  defineMethod({
    name: 'omnid.migration.stageBlobChunk',
    permission: 'host-admin',
    params: OmnidMigrationBlobChunkRequestSchema,
    handler: async (params, context) => {
      requireMigrationRuntimeClient(context)
      return context.runtime.stageOmnidMigrationBlobChunk(params)
    }
  }),
  defineMethod({
    name: 'omnid.migration.abortCatalog',
    permission: 'host-admin',
    params: OmnidMigrationCatalogParams,
    handler: async (params, context) => {
      requireMigrationRuntimeClient(context)
      return context.runtime.abortStagedOmnidMigrationCatalog(migrationManifest(params), {
        signal: context.signal
      })
    }
  }),
  // Why a reference: a source fenced on a manifest no request can carry must still be releasable.
  defineMethod({
    name: 'omnid.migration.abortCatalogByReference',
    permission: 'host-admin',
    params: OmnidMigrationCatalogReferenceParams,
    handler: async (params, context) => {
      requireMigrationRuntimeClient(context)
      return context.runtime.abortStagedOmnidMigrationCatalogByReference(params, {
        signal: context.signal
      })
    }
  }),
  defineMethod({
    name: 'omnid.migration.catalogState',
    permission: 'host-admin',
    params: OmnidMigrationCatalogParams,
    handler: async (params, context) => {
      requireMigrationRuntimeClient(context)
      return context.runtime.getOmnidMigrationCatalogState(migrationManifest(params))
    }
  })
]

function migrationManifest(params: z.infer<typeof OmnidMigrationCatalogParams>) {
  const manifest = parseOmnidMigrationManifest(params.manifest)
  // Raw, not parsed: parsing drops fields this host predates, which a newer client signed.
  assertOmnidMigrationManifestDigest(params.manifest)
  assertOmnidMigrationSourceServedHere(manifest.source)
  return manifest
}

function requireMigrationRuntimeClient(context: RpcContext): void {
  if (context.clientKind !== 'runtime' || !context.pairedDeviceId) {
    throw new Error('omnid_migration_runtime_client_required')
  }
}
