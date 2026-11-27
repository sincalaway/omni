import type { PersistedTrustedOmniHooks } from '../../../../src/shared/workspace-setup/omni-yaml-hook-types'
import { folderIdOfSelector } from '../../../../src/shared/workspace/identity/workspace-scope'
import type { OmniHookTrustPrompt } from '../../components/hook-trust/OmniHookTrustDrawer'
import { newWorkspaceUiStateRead } from '../../new-workspace/creation/runtime/new-workspace-operations'
import {
  isOmniHookTrusted,
  usesVersionedOmniHookTrust,
  wasOmniHookPreviouslyApproved
} from '../../new-workspace/creation/setup-hook-trust'
import type { Worktree } from '../../worktree/workspace-list/workspace-list-types'
import { worktreeArchiveHookTrustRead } from '../host-screen-operations'
import type { RowClients } from './use-host-worktree-delete'

type ArchiveHookDecision =
  | { kind: 'run' | 'skip' }
  | {
      kind: 'ask'
      prompt: OmniHookTrustPrompt
      trust: PersistedTrustedOmniHooks
      repos: readonly { id: string }[] | null
    }

// Desktop's ensureHooksConfirmed('archive'): a script that cannot be inspected or checked against trust does not run.
export async function decideArchiveHookRun(
  args: RowClients & {
    repos: readonly { id: string }[] | null
    item: Worktree
    approvedArchiveHash?: string
  }
): Promise<ArchiveHookDecision> {
  const { repoId } = args.item
  // A folder's Archive script belongs to its project group, which repo.hooks cannot read.
  if (folderIdOfSelector(args.item.worktreeId) !== undefined) {
    return { kind: 'skip' }
  }
  try {
    const hooks = worktreeArchiveHookTrustRead.interpret(
      await worktreeArchiveHookTrustRead.request(args.rowClient, { repo: `id:${repoId}` })
    )
    if (!hooks.accepted || hooks.value === undefined) {
      return { kind: 'skip' }
    }
    const archiveTrust = hooks.value
    if (archiveTrust === null) {
      return { kind: 'run' }
    }
    // Trust lives on the paired desktop, whichever host owns the workspace.
    const ui = newWorkspaceUiStateRead.interpret(
      await newWorkspaceUiStateRead.request(args.desktopClient)
    )
    if (!ui.accepted) {
      return { kind: 'skip' }
    }
    const trust = ui.value?.trustedOmniHooks ?? {}
    if (
      archiveTrust.contentHash === args.approvedArchiveHash ||
      isOmniHookTrusted(trust, args.repos, repoId, 'archive', archiveTrust.contentHash)
    ) {
      return { kind: 'run' }
    }
    return {
      kind: 'ask',
      trust,
      repos: args.repos,
      prompt: {
        kind: 'archive',
        repoId,
        repoName: args.item.repo,
        scriptContent: archiveTrust.scriptContent,
        contentHash: archiveTrust.contentHash,
        previouslyApproved: wasOmniHookPreviouslyApproved(trust, repoId, 'archive'),
        versionOnly: usesVersionedOmniHookTrust(args.repos, repoId)
      }
    }
  } catch {
    return { kind: 'skip' }
  }
}
