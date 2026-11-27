import type { PersistedState } from '../../../../shared/omni-profiles/persisted-state-types'

import {
  type OmnidMigrationDormantStatePayload,
  serializeOmnidMigrationValue
} from '../../../../shared/omnid-migration/omnid-migration-manifest'
import { canonicalWorktreeIdentity } from '../../../../shared/worktree/identity'
import { composeWorktreeHostIdentity } from '../../../../shared/worktree/host-qualified-identity'
import { omitDefaultWorktreeMetaFields } from '../../../../shared/worktree/metadata/meta-persisted-defaults'

export function assertOmnidDestinationCanonicalMetadata(
  state: PersistedState,
  entries: OmnidMigrationDormantStatePayload['worktreeMeta']
): void {
  for (const { worktreeId, meta } of entries) {
    const alias = composeWorktreeHostIdentity('local', worktreeId)
    const identities = state.worktreeIdentityAliases?.[alias] ?? []
    const expectedKey = meta.instanceId
      ? canonicalWorktreeIdentity({
          worktreeId,
          executionHostId: 'local',
          instanceId: meta.instanceId
        })
      : undefined
    const candidates = new Set([
      ...identities,
      ...(expectedKey && state.worktreeMetaByIdentity?.[expectedKey] ? [expectedKey] : [])
    ])
    if (
      candidates.size > 1 ||
      [...candidates].some((key) => {
        const current = state.worktreeMetaByIdentity?.[key]
        return (
          !current ||
          key !== expectedKey ||
          serializeOmnidMigrationValue(omitDefaultWorktreeMetaFields(current)) !==
            serializeOmnidMigrationValue(omitDefaultWorktreeMetaFields(meta))
        )
      })
    ) {
      throw new Error(`omnid_migration_dormant_id_conflict:worktree_meta:${worktreeId}`)
    }
  }
}
