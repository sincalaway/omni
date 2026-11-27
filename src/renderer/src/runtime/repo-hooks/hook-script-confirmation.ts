import type { AppState } from '@/store/types'
import type { ExecutionHostId } from '../../../../shared/execution-host/execution-host'
import {
  canUseRepoWideTrust,
  isOmniHookContentApproved,
  isOmniHookRepoIdOnSeveralHosts,
  isOmniHookRepoTrusted,
  type OmniHookTrustKind
} from '../../../../shared/workspace-setup/hooks/omni-hook-trust-entries'
import { MODAL_DISMISSED_KEY } from '@/store/slices/ui/modal-slot-dismissal'
import { hashOmniHookScript } from './omni-hook-trust'
import { findHookRepo } from './hook-owner-resolution'

export type HookTrustContext = 'workspace' | 'vm' | 'automation'
export type SkippedSetupReview = 'created-branch' | 'automation'

export function usesVersionedHookTrust(
  state: AppState,
  repoId: string,
  context: HookTrustContext
): boolean {
  return context === 'vm' || isOmniHookRepoIdOnSeveralHosts(state.repos, repoId)
}

export function isDesktopHookRepoTrusted(
  state: AppState,
  repoId: string,
  context: HookTrustContext
): boolean {
  return context === 'vm'
    ? canUseRepoWideTrust(state.trustedOmniHooks, state.repos, repoId)
    : isOmniHookRepoTrusted(state.trustedOmniHooks, state.repos, repoId)
}

const NEVER_CANCEL_TRUST_CHECK = (): boolean => false

/** A run carries the approved content's hash (empty content included) unless the whole repo is trusted. */
export type HookTrustApproval = { decision: 'run' | 'skip'; approvedContentHash?: string }

export const SKIP: HookTrustApproval = { decision: 'skip' }
export const RUN_ANY: HookTrustApproval = { decision: 'run' }

export async function confirmScriptContent(
  state: AppState,
  repoId: string,
  scriptKind: OmniHookTrustKind,
  scriptContent: string,
  hostId?: ExecutionHostId,
  isCancelled: () => boolean = NEVER_CANCEL_TRUST_CHECK,
  signal?: AbortSignal,
  skippedSetupReview?: SkippedSetupReview,
  context: HookTrustContext = 'workspace'
): Promise<HookTrustApproval> {
  if (isCancelled() || signal?.aborted) {
    return SKIP
  }
  if (isDesktopHookRepoTrusted(state, repoId, context)) {
    return RUN_ANY
  }

  const versionOnly = usesVersionedHookTrust(state, repoId, context)
  const contentHash = await hashOmniHookScript(scriptContent)
  if (isCancelled() || signal?.aborted) {
    return SKIP
  }
  const approved: HookTrustApproval = { decision: 'run', approvedContentHash: contentHash }
  const existingHash = state.trustedOmniHooks[repoId]?.[scriptKind]?.contentHash
  if (
    !scriptContent ||
    (versionOnly &&
      isOmniHookContentApproved(state.trustedOmniHooks, repoId, scriptKind, contentHash))
  ) {
    return approved
  }

  const repo = findHookRepo(state, repoId, hostId)
  const repoName = repo?.displayName ?? 'this repository'
  const previouslyApproved = versionOnly && Boolean(existingHash)

  const decision = await new Promise<'run' | 'trust' | 'skip'>((resolve) => {
    let settled = false
    const settle = (decision: 'run' | 'trust' | 'skip'): void => {
      if (settled) {
        return
      }
      settled = true
      signal?.removeEventListener('abort', cancel)
      resolve(decision)
    }
    const cancel = (): void => {
      // Eviction settles first, so an abort can only close this prompt.
      if (settled) {
        return
      }
      settle('skip')
      state.closeModal()
    }
    signal?.addEventListener('abort', cancel, { once: true })
    state.openModal('confirm-omni-yaml-hooks', {
      repoId,
      repoName,
      scriptKind,
      scriptContent,
      contentHash,
      previouslyApproved,
      versionOnly,
      repoWideTrust: !isOmniHookRepoIdOnSeveralHosts(state.repos, repoId),
      automation: context === 'automation',
      ...(skippedSetupReview ? { skippedSetupReview } : {}),
      onResolve: settle,
      // Why: eviction must fail closed without stranding the singleton trust queue.
      [MODAL_DISMISSED_KEY]: () => settle('skip')
    })
  })
  return decision === 'trust' && !versionOnly ? RUN_ANY : decision !== 'skip' ? approved : SKIP
}
