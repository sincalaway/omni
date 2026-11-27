// Keep claims, tunnels and registration until the host proves server exit.
import type {
  OmnidManagedCancelStopResult,
  OmnidManagedForgetResult,
  OmnidManagedStopResult
} from '../../../shared/remote-runtime/omnid-lifecycle/omnid-managed-runtime'
import type { OmnidDaemonRetirementVerdict } from '../../../shared/remote-runtime/omnid-lifecycle/omnid-stop-request'
import { removeManagedOmnidEnvironment } from '../../../shared/remote-runtime/host-store/runtime-environment-managed-omnid-store'
import { listEnvironments } from '../../../shared/remote-runtime/host-store/runtime-environment-store'
import { findManagedSshTwin } from '../../../shared/remote-runtime/host-catalog/runtime-environment-host-key-match'
import type {
  KnownRuntimeEnvironment,
  OmnidSshDeploymentLink
} from '../../../shared/remote-runtime/host-catalog/runtime-environments'
import { recoverInterruptedOmnidActivation } from '../activation/omnid-activation-recovery'
import { withStaleOmnidActivationRecoveryLock } from '../activation/omnid-activation-lock'
import { readOmnidActivationTransaction } from '../activation/omnid-activation-transaction-store'
import { reconcileOmnidDecommission } from './omnid-decommission-recovery'
import { cancelRemoteOmnidManagedStop } from './omnid-managed-remote-stop'
import {
  managedOmnidSlot,
  requireManagedOmnidInfrastructure,
  resolveLinkedOmnidContext
} from './omnid-managed-runtime-context'
import { closeOmnidManagedTunnel, ensureOmnidManagedTunnel } from './omnid-managed-tunnel'
import { clearManagedOmnidUpdateDeferral } from './omnid-managed-update-deferrals'
import { removeOmnidMigrationJournalsForDestination } from '../../persistence/migrating-omnid-catalog/cutover-journals/omnid-migration-cutover-journal'
import { decommissionRemoteOmnid } from '../install/omnid-remote-decommission'
import { withManagedOmnidLifecycle } from './omnid-managed-lifecycle'
import { collectManagedTerminalCensus } from './omnid-terminal-census-client'
import { RemoteInstallLockBusyError } from '../install/remote-install-lock'

type ManagedOmnidStopPolicy = {
  isActiveEnvironment: (environmentId: string) => boolean
  retireLocalState: (environmentId: string) => Promise<void> | void
  /** Runs inside the host's lifecycle, so a Connect queued behind the unlink still wins. */
  releaseHostTransport: (sshTargetId: string) => Promise<void>
}

type Refusal = Extract<OmnidManagedStopResult, { outcome: 'refused' }>
type Stopped = { version: string | null; retirement: OmnidDaemonRetirementVerdict | null }

function refuse(verdict: Refusal['verdict'], code: string, reason: string): Refusal {
  return { outcome: 'refused', verdict, code, reason }
}

export async function stopManagedOmnidEnvironment(
  userDataPath: string,
  args: { selector: string; signal?: AbortSignal },
  policy: ManagedOmnidStopPolicy
): Promise<OmnidManagedStopResult> {
  return await withManagedOmnidLifecycle(userDataPath, args.selector, async (managed) => {
    const { environment, deployment } = managed
    if (policy.isActiveEnvironment(environment.id)) {
      return refuse(
        'live',
        'omnid_stop_active_environment',
        'This server is the default host for new projects. Choose another one under New projects open on before stopping it.'
      )
    }
    const stopped = await stopRemote(userDataPath, environment, deployment, args.signal)
    if ('outcome' in stopped) {
      return stopped
    }
    await unlinkEnvironmentLocally(userDataPath, environment, deployment, policy)
    return {
      outcome: 'unlinked',
      verdict: 'exited',
      environmentId: environment.id,
      sshTargetId: deployment.sshTargetId,
      stoppedVersion: stopped.version,
      retirement: stopped.retirement
    }
  })
}

/** Forget local state without assuming host exit; later connects may relink a still-running server. */
export async function forgetManagedOmnidEnvironment(
  userDataPath: string,
  args: { selector: string },
  policy: ManagedOmnidStopPolicy
): Promise<OmnidManagedForgetResult> {
  return await withManagedOmnidLifecycle(userDataPath, args.selector, (managed) =>
    forgetLinkedEnvironment(userDataPath, managed, policy)
  )
}

/** Forget one of two saved entries for one managed server; the other keeps managing it, so the host is not contacted. */
export async function forgetRedundantManagedOmnidEnvironment(
  userDataPath: string,
  args: { selector: string },
  policy: ManagedOmnidStopPolicy
): Promise<OmnidManagedForgetResult> {
  return await withManagedOmnidLifecycle(userDataPath, args.selector, async (managed) => {
    // Checked in the queue and unlinked in the same tick, so two Removes cannot each count the other as the twin.
    if (!findManagedSshTwin(await listEnvironments(userDataPath), managed.environment)) {
      return refuse(
        'live',
        'omnid_forget_no_managed_twin',
        'No other saved entry manages this server anymore, so removing this one would leave it unmanaged. Stop it instead.'
      )
    }
    return forgetLinkedEnvironment(userDataPath, managed, policy)
  })
}

async function forgetLinkedEnvironment(
  userDataPath: string,
  {
    environment,
    deployment
  }: { environment: KnownRuntimeEnvironment; deployment: OmnidSshDeploymentLink },
  policy: ManagedOmnidStopPolicy
): Promise<OmnidManagedForgetResult> {
  if (policy.isActiveEnvironment(environment.id)) {
    return refuse(
      'live',
      'omnid_forget_active_environment',
      'This server is the default host for new projects. Choose another one under New projects open on before forgetting it.'
    )
  }
  await unlinkEnvironmentLocally(userDataPath, environment, deployment, policy)
  return {
    outcome: 'forgotten',
    verdict: 'unverifiable',
    environmentId: environment.id,
    sshTargetId: deployment.sshTargetId
  }
}

async function stopRemote(
  userDataPath: string,
  environment: KnownRuntimeEnvironment,
  deployment: OmnidSshDeploymentLink,
  signal?: AbortSignal,
  retried = false
): Promise<Stopped | Refusal> {
  const context = await resolveLinkedOmnidContext(environment, deployment, signal)
  const slot = managedOmnidSlot(context, deployment.remotePort, signal)
  const transaction = await readOmnidActivationTransaction(slot)
  if (transaction?.operation === 'decommission') {
    // Resume the exact interrupted stop from its journal.
    const recovered = await recoverInterruptedOmnidActivation(slot)
    if (recovered.outcome === 'recovered' && recovered.activeVersion === null) {
      return { version: transaction.activeVersion, retirement: null }
    }
    if (recovered.outcome === 'refused') {
      return refuse(recovered.verdict, recovered.code, recovered.reason)
    }
    if (recovered.outcome === 'pending') {
      return refuse('unverifiable', recovered.code, recovered.reason)
    }
    // Another run may settle recovery first; restart from its resulting record.
    if (recovered.outcome === 'none') {
      return retried
        ? refuse(
            'unverifiable',
            'omnid_stop_journal_changed',
            'Another run on this server changed its stop while this one waited. Refresh and retry.'
          )
        : stopRemote(userDataPath, environment, deployment, signal, true)
    }
    return refuse(
      'live',
      'omnid_stop_withdrawn',
      'The interrupted stop was withdrawn and the server keeps serving. Stop it again.'
    )
  }
  if (transaction) {
    return refuse(
      'unverifiable',
      'omnid_activation_recovery_required',
      'An earlier update on this server was interrupted. Recover it before stopping.'
    )
  }
  const record = context.activationRecord
  if (!record.active) {
    return { version: null, retirement: null }
  }
  const census = await collectManagedTerminalCensus(userDataPath, environment, record)
  const result = await decommissionRemoteOmnid({ ...slot, record, census })
  if (result.outcome === 'refused') {
    return refuse(result.verdict, result.code, result.reason)
  }
  return { version: result.version, retirement: result.retirement }
}

async function unlinkEnvironmentLocally(
  userDataPath: string,
  environment: KnownRuntimeEnvironment,
  deployment: OmnidSshDeploymentLink,
  policy: ManagedOmnidStopPolicy
): Promise<void> {
  // Remove registration before releasing claims so crashes leave a resumable hidden target.
  await removeManagedOmnidEnvironment(userDataPath, environment.id)
  await policy.retireLocalState(environment.id)
  await closeOmnidManagedTunnel(environment.id)
  const { claims } = requireManagedOmnidInfrastructure()
  claims.releaseForUserRemoval(deployment.sshTargetId, environment.id)
  clearManagedOmnidUpdateDeferral(environment.id)
  await claims.flush()
  // Clear journals after the fence; stale leftovers are recoverable on later conversion.
  removeOmnidMigrationJournalsForDestination(userDataPath, deployment.sshTargetId, environment.id)
  // No server serves the host now, and an unserved host never stays connected.
  await policy.releaseHostTransport(deployment.sshTargetId)
}

export async function cancelManagedOmnidStop(
  userDataPath: string,
  args: { selector: string; signal?: AbortSignal }
): Promise<OmnidManagedCancelStopResult> {
  return await withManagedOmnidLifecycle(userDataPath, args.selector, async (managed) => {
    const { environment, deployment } = managed
    const context = await resolveLinkedOmnidContext(environment, deployment, args.signal)
    const slot = managedOmnidSlot(context, deployment.remotePort, args.signal)
    let result: OmnidManagedCancelStopResult
    try {
      result = await withStaleOmnidActivationRecoveryLock(slot, async (lock) => {
        const transaction = await readOmnidActivationTransaction(slot)
        if (transaction?.operation !== 'decommission') {
          if (transaction) {
            lock.retain()
          }
          return { outcome: 'none' }
        }
        if (transaction.phase === 'process-exited') {
          lock.retain()
          return { outcome: 'already-stopped' }
        }
        if (transaction.request) {
          const cancellation = await cancelRemoteOmnidManagedStop(slot, transaction.request)
          if (cancellation.outcome !== 'canceled') {
            lock.retain()
            return {
              outcome: 'refused',
              verdict: 'live',
              code: 'omnid_stop_already_dispatched',
              reason: 'omnid already acted on the stop and is shutting down; it cannot be canceled.'
            }
          }
        }
        const kept = await reconcileOmnidDecommission(slot, {
          action: 'keep-serving',
          version: transaction.activeVersion
        })
        if (kept.outcome !== 'recovered' || !kept.activeVersion) {
          lock.retain()
          return {
            outcome: 'refused',
            verdict: 'unverifiable',
            code: 'omnid_stop_cancel_unverifiable',
            reason: 'The stop was withdrawn but the server could not be shown to be serving.'
          }
        }
        return { outcome: 'canceled', activeVersion: kept.activeVersion }
      })
    } catch (error) {
      if (error instanceof RemoteInstallLockBusyError) {
        return {
          outcome: 'refused',
          verdict: 'unverifiable',
          code: 'omnid_stop_still_running',
          reason: 'A stop on this server may still be running. Retry after it settles.'
        }
      }
      throw error
    }
    if (result.outcome === 'canceled') {
      await ensureOmnidManagedTunnel(userDataPath, environment.id)
    }
    return result
  })
}
