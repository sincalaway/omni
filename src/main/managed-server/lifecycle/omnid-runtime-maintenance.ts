import { getAppEnvironment } from '../../../shared/app-lifecycle/app-environment'
import { redactRuntimeEnvironment } from '../../../shared/remote-runtime/host-catalog/runtime-environments'
import type {
  OmnidManagedDeployResult,
  OmnidManagedPastLiveTerminals
} from '../../../shared/remote-runtime/omnid-lifecycle/omnid-managed-runtime'

import { materializeOmnidArtifact } from '../../omnid/artifact-slots/omnid-artifact-materializer'
import { wakeAlreadyActiveOmnid } from './omnid-already-active-wake'
import {
  clearManagedOmnidUpdateDeferral,
  recordManagedOmnidUpdateDeferral
} from './omnid-managed-update-deferrals'

import {
  isForceableOmnidDeferral,
  managedOmnidSlot,
  probeManagedOmnidReadiness,
  resolveLinkedOmnidContext
} from './omnid-managed-runtime-context'

import type { requireManagedOmnidEnvironment } from './omnid-managed-runtime-context'

import type { OmnidRemoteContext } from '../install/omnid-remote-context'
import { deployOmnid } from '../install/omnid-remote-deploy'
import type { OmnidDeployOptions } from '../install/omnid-remote-deploy'
import type { OmnidUpdateForce } from '../activation/omnid-update-plan'
import { OMNID_ACTIVATION_POLICY_REFUSED_CODE } from '../activation/omnid-installed-activation'
import {
  pruneManagedOmnidVersions,
  pruneSupersededOmnidCandidates
} from './omnid-managed-version-gc'

import { clearOmnidUpdateFailedThisLaunch } from './omnid-managed-update-failure-memory'
import {
  admitConfirmedIncumbent,
  admitOmnidRecordForIntent,
  managedOmnidUpdateForce
} from './omnid-managed-update-decision'
import { collectManagedTerminalCensus } from './omnid-terminal-census-client'
import { updateTerminalCounts } from '../activation/omnid-fenced-stop'
import { refreshMaintainedOmnidPairing } from './omnid-maintenance-pairing-refresh'
import type { LifecycleArgs } from './omnid-managed-lifecycle'
import { withManagedOmnidLifecycle, followLaunchedServerPort } from './omnid-managed-lifecycle'

export async function updateManagedOmnidEnvironment(
  userDataPath: string,
  args: LifecycleArgs & {
    force?: boolean
    pastLiveTerminals?: OmnidManagedPastLiveTerminals
    endInProcessTerminals?: boolean
  }
): Promise<OmnidManagedDeployResult> {
  const { pastLiveTerminals } = args
  // Update anyway keeps Update's version admission even if a caller also passed force.
  const intent = args.force && !pastLiveTerminals ? 'force' : 'update'
  return await withManagedOmnidLifecycle(userDataPath, args.selector, async (managed) => {
    const admitIntent = admitOmnidRecordForIntent(intent, getAppEnvironment().getVersion())
    // Checked under the host fence: another desktop may have activated a build since the confirm.
    const admitRecord: NonNullable<OmnidDeployOptions['admitRecord']> = pastLiveTerminals
      ? admitConfirmedIncumbent(admitIntent, pastLiveTerminals.incumbentVersion)
      : admitIntent
    // A confirmed uncounted census needs full force, which still requires proof no daemon is running.
    const force = managedOmnidUpdateForce(args)
    const result = await runManagedOmnidUpdate(
      userDataPath,
      managed,
      await resolveLinkedOmnidContext(managed.environment, managed.deployment, args.signal),
      { signal: args.signal, force, admitRecord }
    )
    // A completed manual update clears automatic failure suppression; deferred attempts do not.
    if (result.outcome !== 'deferred') {
      clearOmnidUpdateFailedThisLaunch({ kind: 'ssh', id: managed.deployment.sshTargetId })
    }
    return result
  })
}

export async function runManagedOmnidUpdate(
  userDataPath: string,
  { environment, deployment }: Awaited<ReturnType<typeof requireManagedOmnidEnvironment>>,
  context: OmnidRemoteContext,
  args: {
    force?: OmnidUpdateForce
    signal?: AbortSignal
    localOmnidDir?: string
    admitRecord?: OmnidDeployOptions['admitRecord']
  }
): Promise<OmnidManagedDeployResult> {
  const { countFirst, ...recount } = updateTerminalCounts((options) =>
    collectManagedTerminalCensus(
      userDataPath,
      environment,
      context.activationRecord,
      undefined,
      options
    )
  )
  const census = await countFirst()
  const localOmnidDir =
    args.localOmnidDir ??
    (await materializeOmnidArtifact(context.serverTarget, { signal: args.signal }))
  const slot = managedOmnidSlot(context, deployment.remotePort, args.signal)
  const result = await deployOmnid({
    ...slot,
    localOmnidDir,
    target: context.serverTarget,
    census,
    ...recount,
    censusRecord: context.activationRecord,
    force: args.force,
    appVersion: getAppEnvironment().getVersion(),
    ...(args.admitRecord ? { admitRecord: args.admitRecord } : {})
  })
  if (result.outcome === 'installed-not-activated') {
    const deferral = {
      outcome: 'deferred' as const,
      candidateVersion: result.fullVersion,
      code: result.code,
      reason: result.reason,
      // Force may override policy deferrals, including a newer host build.
      forceable:
        isForceableOmnidDeferral(result) || result.code === OMNID_ACTIVATION_POLICY_REFUSED_CODE
    }
    // Policy refusal is final for this host, not a transient update to retry.
    if (result.code !== OMNID_ACTIVATION_POLICY_REFUSED_CODE) {
      recordManagedOmnidUpdateDeferral(environment.id, deferral, context.activationRecord)
    }
    await pruneSupersededOmnidCandidates(slot, context.serverTarget, result.fullVersion)
    return deferral
  }
  clearManagedOmnidUpdateDeferral(environment.id)
  const alreadyActive = result.outcome === 'already-active'
  const managed = { environmentId: environment.id, hostLabel: context.target.label }
  const started = alreadyActive && (await wakeAlreadyActiveOmnid(slot, managed))
  const readiness = await probeManagedOmnidReadiness(
    context,
    localOmnidDir,
    result.fullVersion,
    args.signal
  )
  await pruneManagedOmnidVersions({
    slot,
    serverTarget: context.serverTarget,
    activeVersion: result.fullVersion,
    readiness
  })
  const updated = await refreshMaintainedOmnidPairing(userDataPath, environment.id, readiness)
  if (started || result.outcome !== 'already-active') {
    await followLaunchedServerPort(userDataPath, environment.id)
  }
  return {
    outcome: result.outcome === 'already-active' ? 'already-current' : 'updated',
    environment: redactRuntimeEnvironment(updated),
    activeVersion: result.fullVersion
  }
}
