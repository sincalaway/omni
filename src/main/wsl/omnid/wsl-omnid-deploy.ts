import type { WslHostDeferredUpdate } from '../../../shared/remote-runtime/wsl-hosts/wsl-host-types'
import type { WslOmnidLaunch, WslOmnidDeployOptions } from './wsl-omnid-launch-contract'
/** D1/D2b/D8 reuse SSH installation, activation journals/fences and admission over wsl.exe. C5 pairs through the reported loopback port. */
import { getAppEnvironment } from '../../../shared/app-lifecycle/app-environment'

import { OMNID_MANAGED_REMOTE_PORT } from '../../../shared/remote-runtime/omnid-lifecycle/omnid-managed-runtime'
import type { ServeReadiness } from '../../server/serve-readiness'

import { recoverInterruptedOmnidActivation } from '../../managed-server/activation/omnid-activation-recovery'
import { readOmnidActivationRecord } from '../../managed-server/activation/omnid-activation-record-store'
import { materializeOmnidArtifact } from '../../omnid/artifact-slots/omnid-artifact-materializer'
import type { OmnidHostTransport } from '../../managed-server/install/omnid-host-transport'
import { OMNID_ACTIVATION_POLICY_REFUSED_CODE } from '../../managed-server/activation/omnid-installed-activation'
import { omnidBoundPort } from '../../managed-server/lifecycle/omnid-managed-bound-port'
import {
  isForceableOmnidDeferral,
  managedOmnidDeployPolicy,
  managedOmnidSlot
} from '../../managed-server/lifecycle/omnid-managed-runtime-context'
import { isWaitingOmnidUpdateDeferral } from '../../managed-server/lifecycle/omnid-managed-auto-update'
import { clearOmnidUpdateFailedThisLaunch } from '../../managed-server/lifecycle/omnid-managed-update-failure-memory'
import type { OmnidUpdateIntent } from '../../managed-server/lifecycle/omnid-managed-update-decision'
import type { OmnidActivationRecord } from '../../managed-server/activation/omnid-activation-record'
import { errorMessage } from '../../../shared/errors/error-message'
import { pruneWslOmnidVersionsUntilClean } from './wsl-omnid-version-gc-memo'
import { pruneSupersededOmnidCandidates } from '../../managed-server/lifecycle/omnid-managed-version-gc'
import { wakeAlreadyActiveOmnid } from '../../managed-server/lifecycle/omnid-already-active-wake'
import { OmnidActiveReadinessError } from '../../managed-server/activation/omnid-active-readiness'
import { WslDistroNotRunningError } from './wsl-omnid-connection-errors'
import {
  deployOmnid,
  type OmnidDeployOptions
} from '../../managed-server/install/omnid-remote-deploy'
import { isWslMoveUnderwayOnHost } from '../../persistence/moving-wsl-projects/orchestration/wsl-move-running-moves'
import { readLocalFullVersion } from '../../managed-server/install/remote-versioned-install'
import { createWslDistroHolder } from '../discovery/wsl-distro-holder'

import { defaultWslOmnidEnvironmentId } from './wsl-omnid-environment-id'
import { readWslDistroRegistryIdShared } from '../discovery/wsl-distro-registry-id'
import type { WslOmnidHostTarget } from './wsl-omnid-host-target'
import { createWslOmnidHostTransport } from './wsl-omnid-host-transport'
import { holdWslDistroWithContext } from './wsl-omnid-held-context'
import { deployWslOmnidWithOneFence } from './wsl-omnid-one-fence-deploy'
import { removeFailedFreshWslOmnidInstall } from './wsl-omnid-failed-install-removal'
import {
  probeWslActiveOmnid,
  readWslOmnidPid,
  type WslOmnidLaunchMode
} from './wsl-omnid-active-probe'
import { relaunchAsWslHost } from './wsl-omnid-host-relaunch'
import { wslOmnidConnectStateHints } from './wsl-omnid-connect-state-snapshot'
import { readWslOmnidIncumbent, type WslOmnidIncumbent } from './wsl-omnid-incumbent'
import { adoptUnrecordedWslOmnid } from './wsl-omnid-instance-adoption'
import {
  admitWslOmnidLaunch,
  readRestoredWslOmnidRecord,
  recordWslOmnidUpdateFailure,
  wslOmnidDeferralCode,
  wslOmnidDeferralFailure
} from './wsl-omnid-update-admission'
import { withOwnBuildLaunchEnv } from './wsl-omnid-own-build-launch-env'
import { WSL_NODE_RUNTIME_DOWNLOAD_BUDGET } from '../execution/wsl-node-runtime-download-budget'

/** Until the persisted deployment record (C7) assigns one, the environment is keyed per distro. */
export { defaultWslOmnidEnvironmentId }

export async function deployAndLaunchWslOmnid(
  distro: string,
  options: WslOmnidDeployOptions = {}
): Promise<WslOmnidLaunch> {
  const name = distro.trim()
  if (!name) {
    throw new Error('A WSL distro name is required')
  }
  const target: WslOmnidHostTarget = {
    kind: 'wsl',
    id: options.environmentId ?? defaultWslOmnidEnvironmentId(name),
    distro: name,
    label: options.label ?? name
  }
  const conn = options.createTransport?.(target) ?? createWslOmnidHostTransport({ target })
  try {
    return await launchOverTransport(name, target, conn, options)
  } finally {
    conn.dispose?.()
  }
}

async function launchOverTransport(
  name: string,
  target: WslOmnidHostTarget,
  transport: OmnidHostTransport,
  options: WslOmnidDeployOptions
): Promise<WslOmnidLaunch> {
  const { signal } = options
  let ownBuildVersion: string | null = null
  // Set by the serving probe; readyLaunch reads the pid itself for any other version.
  let probed: { fullVersion: string; pid: number | null } | null = null
  const conn = withOwnBuildLaunchEnv(transport, () => ownBuildVersion)
  // Acquire a holder before launch or WSL can idle-stop omnid's distro.
  const holder = options.holder ?? createWslDistroHolder({ userDataPath: userDataPath() })
  // Read GUID alongside deploy; failure leaves the record without one.
  const distroId = (options.readRegistryId ?? readWslDistroRegistryIdShared)(name).catch(() => null)
  options.onStage?.('starting-distro')
  const first = await holdWslDistroWithContext(name, target, conn, holder, signal)
  const { held, connectState } = first
  let context = first.context
  const hints = wslOmnidConnectStateHints(connectState, context.activationRecord)
  const slot = managedOmnidSlot(context, OMNID_MANAGED_REMOTE_PORT, signal)
  const recovery = await recoverInterruptedOmnidActivation(slot, connectState ?? undefined)
  if (recovery.outcome === 'pending' || recovery.outcome === 'refused') {
    throw new Error(recovery.reason)
  }
  if (recovery.outcome === 'recovered') {
    context = { ...context, activationRecord: await readOmnidActivationRecord(slot) }
  }
  // Adopt unrecorded omnid before deploy/wake or its instance lock blocks launch.
  const adoption = await adoptUnrecordedWslOmnid(
    slot,
    context.activationRecord,
    undefined,
    hints.instanceLock(context.activationRecord)
  )
  if (adoption.outcome === 'adopted') {
    context = { ...context, activationRecord: adoption.record }
  }
  options.onStage?.('installing-server')
  const localOmnidDir = await materializeOmnidArtifact(context.serverTarget, {
    signal,
    trustVerificationRecord: true,
    ...(options.templateDir ? { templateDir: options.templateDir } : {})
  })
  const appVersion = getAppEnvironment().getVersion()
  const candidateVersion = readLocalFullVersion(localOmnidDir)
  ownBuildVersion = candidateVersion
  const failureHost = { kind: 'wsl', id: target.id } as const
  const intent = options.intent ?? 'connect'
  const admit = (record: OmnidActivationRecord, admitIntent: OmnidUpdateIntent) =>
    admitWslOmnidLaunch(
      {
        slot,
        record,
        candidateVersion,
        appVersion,
        host: failureHost,
        intent: admitIntent,
        moveRunning: isWslMoveUnderwayOnHost(userDataPath(), name)
      },
      name,
      readyLaunch
    )
  const admitted = await admit(context.activationRecord, intent)
  if ('outcome' in admitted) {
    return admitted
  }
  context = { ...context, activationRecord: admitted }
  const incumbentVersion = context.activationRecord.active
  // Only version changes need incumbent census; same-version connects deploy as no-ops.
  const incumbent: WslOmnidIncumbent | null =
    incumbentVersion && incumbentVersion !== candidateVersion
      ? await (options.readIncumbent ?? readWslOmnidIncumbent)({
          context,
          slot,
          paired: options.pairedOffer ?? null
        })
      : null
  const deployOnce = (extra: Partial<OmnidDeployOptions>) =>
    deployOmnid({
      ...slot,
      conn,
      localOmnidDir,
      target: context.serverTarget,
      ...managedOmnidDeployPolicy(context, appVersion, intent, options.pastUncountedTerminals),
      ...(incumbent
        ? {
            census: incumbent.census,
            recountCensus: incumbent.recount,
            releaseIncumbentAdmission: incumbent.releaseAdmission
          }
        : {}),
      // Only a confirmed Update anyway passes an uncounted census; plain Force defers it back to that confirm.
      force: options.pastUncountedTerminals ? true : intent === 'force' && 'live-terminals',
      appVersion,
      recordedNodeRuntimeProbe: true,
      localWslHost: true,
      nodeRuntimeDownload: WSL_NODE_RUNTIME_DOWNLOAD_BUDGET,
      onInstallLockWait: options.onInstallLockWait,
      ...extra
    }).catch((error: unknown) => {
      if (!signal?.aborted) {
        recordWslOmnidUpdateFailure(failureHost, incumbentVersion, {
          code: 'omnid_update_failed',
          reason: errorMessage(error)
        })
      }
      throw error
    })
  const { deployed, woken } = await deployWslOmnidWithOneFence(
    slot,
    deployOnce,
    hints.deployPreRead(context.activationRecord)
  )
  if (deployed.outcome === 'installed-not-activated') {
    await removeFailedFreshWslOmnidInstall(slot, deployed)
    const failure = wslOmnidDeferralFailure(deployed)
    recordWslOmnidUpdateFailure(failureHost, incumbentVersion, failure)
    const restored =
      incumbentVersion && failure ? await readRestoredWslOmnidRecord(slot, incumbentVersion) : null
    if (restored) {
      // After rollback proof, serve the restored incumbent on this connect too.
      const retried = await admit(restored, 'connect')
      if ('outcome' in retried) {
        return retried
      }
    }
    const deferredUpdate: WslHostDeferredUpdate = {
      candidateVersion: deployed.fullVersion,
      code: await wslOmnidDeferralCode(slot, deployed, appVersion),
      reason: deployed.reason,
      incumbentVersion,
      forceable:
        isForceableOmnidDeferral(deployed) || deployed.code === OMNID_ACTIVATION_POLICY_REFUSED_CODE
    }
    // Live-terminal deferrals keep the incumbent serving until Update/Force.
    if (
      incumbentVersion &&
      incumbent?.readiness &&
      isWaitingOmnidUpdateDeferral(deployed.code) &&
      // Another client may have activated since census; refuse stale incumbent assumptions.
      (await readOmnidActivationRecord(slot)).active === incumbentVersion
    ) {
      const serving = {
        fullVersion: incumbentVersion,
        readiness: incumbent.readiness
      }
      await pruneSupersededOmnidCandidates(slot, context.serverTarget, deployed.fullVersion)
      return { ...(await readyLaunch(serving)), deferredUpdate }
    }
    return { outcome: 'deferred', distro: name, ...deferredUpdate }
  }
  clearOmnidUpdateFailedThisLaunch(failureHost)
  options.onStage?.('connecting')
  // A holder, not a let: control flow would not see the probe closure set it.
  const launch: { mode: WslOmnidLaunchMode } = { mode: 'unknown' }
  const probe = async () => {
    const answer = await probeWslActiveOmnid(context, localOmnidDir, deployed.fullVersion, signal)
    probed = { fullVersion: deployed.fullVersion, pid: answer.pid }
    launch.mode = answer.launch
    return answer.readiness
  }
  let notWslHost: WslHostDeferredUpdate | null = null
  let readiness: ServeReadiness
  if (deployed.outcome === 'already-active') {
    // A stopped distro ended the active slot with it; the one-fence deploy already woke it.
    await (woken ? null : wakeAlreadyActiveOmnid(slot))
    // Why once more: on a distro still booting, the omnid the wake saw serving can exit before
    // the probe; that is a stopped slot to start, not a failed connect.
    readiness = await probe().catch(async (error: unknown) => {
      if (!(error instanceof OmnidActiveReadinessError) || error.verdict !== 'exited') {
        throw error
      }
      // A `wsl --shutdown` during a no-boot connect must not be undone by this second wake.
      if (options.requireRunning && !(await options.requireRunning())) {
        throw new WslDistroNotRunningError(name)
      }
      await wakeAlreadyActiveOmnid(slot)
      return probe()
    })
    // Started without the WSL host marker (#43632): restart it as one when no terminal or chat runs.
    if (launch.mode === 'other') {
      const relaunch = await relaunchAsWslHost({
        environmentId: target.id,
        context,
        slot,
        fullVersion: deployed.fullVersion,
        paired: options.pairedOffer ?? null,
        moveRunning: isWslMoveUnderwayOnHost(userDataPath(), name),
        readIncumbent: options.readIncumbent,
        reprobe: async () => ({ readiness: await probe(), launch: launch.mode })
      })
      if (!relaunch.ready) {
        return { outcome: 'deferred', distro: name, ...relaunch.deferredUpdate }
      }
      readiness = relaunch.readiness ?? readiness
      notWslHost = relaunch.deferredUpdate
    }
  } else {
    readiness = await probe()
  }
  await pruneWslOmnidVersionsUntilClean(target.id, {
    slot,
    serverTarget: context.serverTarget,
    activeVersion: deployed.fullVersion,
    readiness
  })
  const ready = await readyLaunch({ fullVersion: deployed.fullVersion, readiness })
  return notWslHost ? { ...ready, deferredUpdate: notWslHost } : ready

  async function readyLaunch(serving: {
    fullVersion: string
    readiness: ServeReadiness
  }): Promise<Extract<WslOmnidLaunch, { outcome: 'ready' }>> {
    // The serving probe already read it; an admission that serves an incumbent did not.
    const pid =
      probed?.fullVersion === serving.fullVersion
        ? probed.pid
        : await readWslOmnidPid(context, serving.fullVersion, signal)
    return {
      outcome: 'ready',
      distro: name,
      distroId: await distroId,
      port: omnidBoundPort(serving.readiness) ?? OMNID_MANAGED_REMOTE_PORT,
      fullVersion: serving.fullVersion,
      pid,
      readiness: serving.readiness,
      holder: held.outcome,
      ...(adoption.outcome === 'adopted'
        ? { adoptedInstance: { version: adoption.version, pid: adoption.pid } }
        : {})
    }
  }
}

function userDataPath(): string {
  return getAppEnvironment().getPath('userData')
}
