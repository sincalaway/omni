import type {
  OmnidMigrationCatalogAbortResult,
  OmnidMigrationCatalogReference,
  OmnidMigrationCatalogReferenceAbortResult,
  OmnidMigrationCatalogState,
  OmnidMigrationManifest
} from '../../../../shared/omnid-migration/omnid-migration-manifest'
import type { OmnidMigrationBlobDescriptor } from '../../../../shared/omnid-migration/omnid-migration-blob-transfer'
import type { Store } from '../../../persistence/loading-store/store'

/** A moved history waits while a shell runs in its worktree: that shell would overwrite it. */
type WorktreeHasLiveShells = (worktreeId: string) => boolean

type OmnidMigrationCatalogFlushStore = Partial<Pick<Store, 'flushPendingOrThrowAsync'>>
type OmnidMigrationCatalogStageStore = OmnidMigrationCatalogFlushStore &
  Partial<Pick<Store, 'stageOmnidMigrationCatalog'>>
type OmnidMigrationCatalogCommitStore = OmnidMigrationCatalogFlushStore &
  Partial<Pick<Store, 'commitStagedOmnidMigrationCatalog' | 'installOmnidMigrationReceivedBlobs'>>
type OmnidMigrationCatalogAbortStore = OmnidMigrationCatalogFlushStore &
  Partial<Pick<Store, 'abortStagedOmnidMigrationCatalog'>>
type OmnidMigrationCatalogAbortByReferenceStore = OmnidMigrationCatalogFlushStore &
  Partial<Pick<Store, 'abortStagedOmnidMigrationCatalogByReference'>>

export async function stageOmnidMigrationCatalogDurably(args: {
  store: OmnidMigrationCatalogStageStore
  manifest: OmnidMigrationManifest
  signal?: AbortSignal
}): Promise<OmnidMigrationCatalogState> {
  // SAFETY: Returned or mutable Store slots retain their original native missing-method failure.
  const result = args.store.stageOmnidMigrationCatalog!(args.manifest)
  await flushMigrationState(args.store, args.signal)
  return result
}

export async function commitStagedOmnidMigrationCatalogDurably(args: {
  store: OmnidMigrationCatalogCommitStore
  manifest: OmnidMigrationManifest
  signal?: AbortSignal
  expectedBlobs?: readonly OmnidMigrationBlobDescriptor[]
  onDurableCommit: () => void
  worktreeHasLiveShells?: WorktreeHasLiveShells
}): Promise<OmnidMigrationCatalogState> {
  // SAFETY: Returned or mutable Store slots retain their original native missing-method failure.
  const result = args.store.commitStagedOmnidMigrationCatalog!(
    args.manifest,
    args.expectedBlobs ? { expectedBlobs: args.expectedBlobs } : {}
  )
  await flushMigrationState(args.store, args.signal)
  args.onDurableCommit()
  installReceivedBlobs(args.store, args.manifest, args.worktreeHasLiveShells)
  return result
}

/** After the durable commit, on its retries and state queries; the store load retries too. */
function installReceivedBlobs(
  store: Partial<Pick<Store, 'installOmnidMigrationReceivedBlobs'>>,
  manifest: OmnidMigrationManifest,
  worktreeHasLiveShells: WorktreeHasLiveShells | undefined
): void {
  try {
    store.installOmnidMigrationReceivedBlobs?.(manifest, { worktreeHasLiveShells })
  } catch (error) {
    // The catalog is committed; a failed install keeps its blob for the next retry.
    console.error('[omnid-migration] installing received blobs failed:', error)
  }
}

export async function abortStagedOmnidMigrationCatalogDurably(args: {
  store: OmnidMigrationCatalogAbortStore
  manifest: OmnidMigrationManifest
  signal?: AbortSignal
}): Promise<OmnidMigrationCatalogAbortResult> {
  // SAFETY: Returned or mutable Store slots retain their original native missing-method failure.
  const result = args.store.abortStagedOmnidMigrationCatalog!(args.manifest)
  // An already-absent retry may follow an in-memory abort whose flush failed.
  if (result.state === 'absent') {
    await flushMigrationState(args.store, args.signal)
    return { ...result, durableAbsent: true }
  }
  return result
}

export async function abortStagedOmnidMigrationCatalogByReferenceDurably(args: {
  store: OmnidMigrationCatalogAbortByReferenceStore
  reference: OmnidMigrationCatalogReference
  signal?: AbortSignal
}): Promise<OmnidMigrationCatalogReferenceAbortResult> {
  // SAFETY: Returned or mutable Store slots retain their original native missing-method failure.
  const result = args.store.abortStagedOmnidMigrationCatalogByReference!(args.reference)
  await flushMigrationState(args.store, args.signal)
  // Either answer is flushed first, so a source that cannot re-send the manifest may act on it.
  return result.state === 'absent'
    ? { ...result, durableAbsent: true }
    : { ...result, durableCommitted: true }
}

export function getOmnidMigrationCatalogState(args: {
  store: Partial<
    Pick<Store, 'getOmnidMigrationCatalogState' | 'installOmnidMigrationReceivedBlobs'>
  >
  manifest: OmnidMigrationManifest
  worktreeHasLiveShells?: WorktreeHasLiveShells
}): OmnidMigrationCatalogState {
  // SAFETY: Returned or mutable Store slots retain their original native missing-method failure.
  const result = args.store.getOmnidMigrationCatalogState!(args.manifest)
  if (result.state === 'committed') {
    installReceivedBlobs(args.store, args.manifest, args.worktreeHasLiveShells)
  }
  return result
}

function flushMigrationState(
  store: OmnidMigrationCatalogFlushStore,
  signal?: AbortSignal
): Promise<void> {
  // SAFETY: Returned or mutable Store slots retain their original native missing-method failure.
  return store.flushPendingOrThrowAsync!({
    signal,
    drainToStableGeneration: false
  })
}
