import type {
  OmnidMigrationCatalogAbortResult,
  OmnidMigrationCatalogReference,
  OmnidMigrationCatalogReferenceAbortResult,
  OmnidMigrationCatalogState,
  OmnidMigrationManifest
} from '../../../../shared/omnid-migration/omnid-migration-manifest'
import type {
  OmnidMigrationSnapshotChunkRequest,
  OmnidMigrationSnapshotChunkResult
} from '../../../../shared/omnid-migration/omnid-migration-scrollback'
import type {
  OmnidMigrationBlobChunkRequest,
  OmnidMigrationBlobChunkResult,
  OmnidMigrationBlobDescriptor
} from '../../../../shared/omnid-migration/omnid-migration-blob-transfer'
import {
  abortStagedOmnidMigrationCatalogByReferenceDurably,
  abortStagedOmnidMigrationCatalogDurably,
  commitStagedOmnidMigrationCatalogDurably,
  getOmnidMigrationCatalogState,
  stageOmnidMigrationCatalogDurably
} from './omnid-migration-catalog-import'
import { OmniRuntimeWithResolveExitWaiters } from '../../terminal/wait/terminal-wait-settlements'
import type { RuntimeStore } from '../../construction/runtime-store-contract'

type MigrationStoreKey =
  | 'stageOmnidMigrationCatalog'
  | 'commitStagedOmnidMigrationCatalog'
  | 'stageOmnidMigrationSnapshotChunk'
  | 'stageOmnidMigrationBlobChunk'
  | 'abortStagedOmnidMigrationCatalog'
  | 'abortStagedOmnidMigrationCatalogByReference'
  | 'getOmnidMigrationCatalogState'
  | 'flushPendingOrThrowAsync'

export abstract class OmniRuntimeWithMigrationCatalog extends OmniRuntimeWithResolveExitWaiters {
  async stageOmnidMigrationCatalog(
    manifest: OmnidMigrationManifest,
    options: { signal?: AbortSignal } = {}
  ): Promise<OmnidMigrationCatalogState> {
    return stageOmnidMigrationCatalogDurably({
      store: this.requireMigrationStore('stageOmnidMigrationCatalog', 'flushPendingOrThrowAsync'),
      manifest,
      signal: options.signal
    })
  }

  async commitStagedOmnidMigrationCatalog(
    manifest: OmnidMigrationManifest,
    options: {
      signal?: AbortSignal
      expectedBlobs?: readonly OmnidMigrationBlobDescriptor[]
    } = {}
  ): Promise<OmnidMigrationCatalogState> {
    return commitStagedOmnidMigrationCatalogDurably({
      store: this.requireMigrationStore(
        'commitStagedOmnidMigrationCatalog',
        'flushPendingOrThrowAsync'
      ),
      manifest,
      signal: options.signal,
      expectedBlobs: options.expectedBlobs,
      worktreeHasLiveShells: this.migrationWorktreeHasLiveShells,
      onDurableCommit: () => {
        this.invalidateResolvedWorktreeCache()
        this.notifyReposChanged()
      }
    })
  }

  stageOmnidMigrationSnapshotChunk(
    request: OmnidMigrationSnapshotChunkRequest
  ): OmnidMigrationSnapshotChunkResult {
    // SAFETY: The virtual Store may differ from the checked Store; preserve its native failure.
    return this.requireMigrationStore('stageOmnidMigrationSnapshotChunk')
      .stageOmnidMigrationSnapshotChunk!(request)
  }

  stageOmnidMigrationBlobChunk(
    request: OmnidMigrationBlobChunkRequest
  ): OmnidMigrationBlobChunkResult {
    // SAFETY: The virtual Store may differ from the checked Store; preserve its native failure.
    return this.requireMigrationStore('stageOmnidMigrationBlobChunk').stageOmnidMigrationBlobChunk!(
      request
    )
  }

  async abortStagedOmnidMigrationCatalog(
    manifest: OmnidMigrationManifest,
    options: { signal?: AbortSignal } = {}
  ): Promise<OmnidMigrationCatalogAbortResult> {
    return abortStagedOmnidMigrationCatalogDurably({
      store: this.requireMigrationStore(
        'abortStagedOmnidMigrationCatalog',
        'flushPendingOrThrowAsync'
      ),
      manifest,
      signal: options.signal
    })
  }

  async abortStagedOmnidMigrationCatalogByReference(
    reference: OmnidMigrationCatalogReference,
    options: { signal?: AbortSignal } = {}
  ): Promise<OmnidMigrationCatalogReferenceAbortResult> {
    return abortStagedOmnidMigrationCatalogByReferenceDurably({
      store: this.requireMigrationStore(
        'abortStagedOmnidMigrationCatalogByReference',
        'flushPendingOrThrowAsync'
      ),
      reference,
      signal: options.signal
    })
  }

  getOmnidMigrationCatalogState(manifest: OmnidMigrationManifest): OmnidMigrationCatalogState {
    return getOmnidMigrationCatalogState({
      store: this.requireMigrationStore('getOmnidMigrationCatalogState'),
      manifest,
      worktreeHasLiveShells: this.migrationWorktreeHasLiveShells
    })
  }

  /** Install deferred migrated history after host-shell discovery; unanswered inventory retries on the next catalog query. */
  async installPendingOmnidMigrationShellHistory(): Promise<void> {
    const store = this.store
    // Every daemon start calls this; no pending blobs must cost no inventory.
    if (
      !store?.installPendingOmnidMigrationReceivedBlobs ||
      !store.hasPendingOmnidMigrationShellHistory?.()
    ) {
      return
    }
    // Inventory first to find restart-surviving shells; real worktrees preserve their restored orchestration receipts.
    if (
      this.ptyController?.listProcesses &&
      !(await this.refreshPtyWorktreeRecordsWithControllerInventory([
        ...(await this.getResolvedWorktreeMap()).values()
      ]))
    ) {
      console.warn('[omnid-migration] shell history waits: the terminal inventory did not answer')
      return
    }
    store.installPendingOmnidMigrationReceivedBlobs({
      worktreeHasLiveShells: this.migrationWorktreeHasLiveShells
    })
  }

  override onPtyExit(
    ...args: Parameters<OmniRuntimeWithResolveExitWaiters['onPtyExit']>
  ): ReturnType<OmniRuntimeWithResolveExitWaiters['onPtyExit']> {
    const worktreeId = this.ptysById.get(args[0])?.worktreeId
    const result = super.onPtyExit(...args)
    if (worktreeId) {
      try {
        this.store?.installDeferredOmnidMigrationShellHistory?.(worktreeId, {
          worktreeHasLiveShells: this.migrationWorktreeHasLiveShells
        })
      } catch (error) {
        console.error('[omnid-migration] installing deferred shell history failed:', error)
      }
    }
    return result
  }

  // Migrated history belongs here; same-id SSH twins never write it.
  private readonly migrationWorktreeHasLiveShells = (worktreeId: string): boolean =>
    this.getLivePtyIdsForWorktree(worktreeId, undefined, { resolvedConnectionId: null }).size > 0

  // Check the captured Store, not a potentially different virtual return.
  private requireMigrationStore(...methods: MigrationStoreKey[]): RuntimeStore {
    const store = this.store
    if (!store || methods.some((method) => typeof store[method] !== 'function')) {
      throw new Error('runtime_unavailable')
    }
    return this.requireStore()
  }
}
