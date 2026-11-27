import type { OmnidMigrationCatalogState } from '../../../../shared/omnid-migration/omnid-migration-manifest'

export async function resolveDurableOmnidCatalogMutation(
  mutate: () => Promise<OmnidMigrationCatalogState>,
  read: () => Promise<OmnidMigrationCatalogState>,
  accepted: (state: OmnidMigrationCatalogState) => boolean
) {
  try {
    return await mutate()
  } catch (mutationError) {
    let observed: OmnidMigrationCatalogState
    try {
      observed = await read()
    } catch {
      throw mutationError
    }
    if (!accepted(observed)) {
      throw mutationError
    }
  }
  // State reads may reflect unflushed mutations; an idempotent acknowledgment proves durability.
  return mutate()
}
