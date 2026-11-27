/** Activate under a durable host fence/journal only after candidate readiness. Recover the incumbent only with safe profile state; retain changed state/snapshot for explicit recovery. */
import { logOmnidActivationOutcome } from '../activation/omnid-activation-outcome-log'
import { join } from 'node:path'
import type { OmnidHostTransport } from './omnid-host-transport'
import type { OmnidUpdateForce } from '../activation/omnid-update-plan'
import { OMNID_INSTALL_MODEL } from './remote-install-model'
import { computeRemoteInstallDir, readLocalFullVersion } from './remote-versioned-install'
import { readOmnidActivationRecord } from '../activation/omnid-activation-record-store'
import type { OmnidActivationRecord } from '../activation/omnid-activation-record'
import type { OmnidActivationVerdict } from '../activation/omnid-activation-gate'
import type { OmnidTerminalCensus } from '../../../shared/remote-runtime/omnid-lifecycle/omnid-terminal-census'
import type { RemoteHostPlatform } from '../../ssh/remote-host/ssh-remote-platform'
import { installOmnidBundle } from './omnid-remote-install'
import type { InstallLockWait } from './remote-install-lock'
import { getAppEnvironment } from '../../../shared/app-lifecycle/app-environment'
import type { NodeRuntimeTarget } from '../../../shared/node-runtime/node-runtime-pin'
import { OMNID_STARTUP_READINESS_TIMEOUT_MS } from '../../../shared/remote-runtime/omnid-distribution/omnid-profile-preflight'
import { materializeOmnidArtifact } from '../../omnid/artifact-slots/omnid-artifact-materializer'
import { readOmnidBundleTarget } from './omnid-deployment-target'
import { resolveOmnidRuntimeTarget } from '../lifecycle/omnid-runtime-target'
import {
  omnidNodeRuntimeInstallOptions,
  type NodeRuntimeDownloadBudget
} from './omnid-node-runtime-install-options'
import {
  omnidActivationFenceExists,
  resolveOmnidActivationReadinessTimeout,
  withOmnidActivationLock
} from '../activation/omnid-activation-lock'
import { activateInstalledOmnid } from '../activation/omnid-installed-activation'
import { omnidActivationFenceRefusal } from '../activation/omnid-activation-fence-hold'

export type OmnidDeployOptions = {
  conn: OmnidHostTransport
  host: RemoteHostPlatform
  remoteHome: string
  /** An already assembled bundle; otherwise materialize the packaged template for this host. */
  localOmnidDir?: string
  /** The bundle's runtime target; read from `localOmnidDir` or probed when absent. */
  target?: NodeRuntimeTarget
  /** Where the pinned runtime archive is cached; defaults beside the omnid artifact cache. */
  runtimeCacheRoot?: string
  nodePath: string
  userDataDir: string
  bindHost: string
  port: number
  /** Caller supplies a protocol-aware census; unanswered host evidence must never become zero live terminals. */
  census: OmnidTerminalCensus
  /** Bind census to its incumbent record; a changed locked record makes earlier counts unverifiable. */
  censusRecord?: OmnidActivationRecord
  /** WSL only: the record and fence this connect read moments ago; skips the same pre-upload reads. */
  preRead?: { record: OmnidActivationRecord; fenceOpen: boolean }
  /** WSL only: a same-version deploy skips its fence; the caller's wake re-checks under its own. */
  sameVersionFencedByCaller?: boolean
  /** Recount under fence just before stopping the same incumbent; uploads may outdate initial counts and failures stay unverifiable. */
  recountCensus: () => Promise<OmnidTerminalCensus>
  /** Best-effort reopen when incumbent keeps serving; admission also expires server-side. */
  releaseIncumbentAdmission: () => Promise<void>
  force?: OmnidUpdateForce
  /** The Omni app version activating, recorded so an older client never downgrades the host. */
  appVersion?: string
  /** Reapply version policy under lock because peer activation/stop may land during upload. */
  admitRecord?: (record: OmnidActivationRecord, candidateVersion: string) => string | null
  readinessTimeoutMs?: number
  /** WSL only; SSH hosts always re-hash the runtime (see `installOmnidBundle`). */
  recordedNodeRuntimeProbe?: boolean
  /** WSL only: bounded Node runtime downloads; SSH keeps the default timing. */
  nodeRuntimeDownload?: NodeRuntimeDownloadBudget
  /** WSL only: the host is a distro on this machine (see `installOmnidBundle`). */
  localWslHost?: boolean
  /** Another install holds this version's lock; lets the UI say what the connect waits for. */
  onInstallLockWait?: (wait: InstallLockWait | null) => void
  now?: () => Date
  sleep?: (ms: number) => Promise<void>
  signal?: AbortSignal
}

export type OmnidDeployResult =
  | { outcome: 'installed-and-activated'; fullVersion: string; verdict: OmnidActivationVerdict }
  | { outcome: 'already-active'; fullVersion: string }
  | {
      outcome: 'installed-not-activated'
      fullVersion: string
      code: string
      reason: string
      /** The candidate's own preflight or launch check failed; a deferral never sets this. */
      startCheckFailed?: true
      /** This deploy uploaded the slot rather than finding it already installed. */
      freshlyInstalled?: true
      /** Full force may pass this uncounted-census deferral once the candidate proves no daemon. */
      forceable?: true
    }

export async function deployOmnid(
  input: OmnidDeployOptions,
  retryClearedFence = true
): Promise<OmnidDeployResult> {
  const target =
    input.target ??
    (input.localOmnidDir
      ? readOmnidBundleTarget(input.localOmnidDir)
      : await resolveOmnidRuntimeTarget(input))
  const runtimeCacheRoot =
    input.runtimeCacheRoot ?? join(getAppEnvironment().getPath('userData'), 'omnid-artifacts')
  const options = {
    ...input,
    target,
    readinessTimeoutMs: resolveOmnidActivationReadinessTimeout(
      input.readinessTimeoutMs,
      OMNID_STARTUP_READINESS_TIMEOUT_MS
    ),
    ...omnidNodeRuntimeInstallOptions(target, runtimeCacheRoot, input),
    localOmnidDir:
      input.localOmnidDir ?? (await materializeOmnidArtifact(target, { signal: input.signal }))
  }
  const fullVersion = readLocalFullVersion(options.localOmnidDir)
  const remoteDir = computeRemoteInstallDir(OMNID_INSTALL_MODEL, options.remoteHome, fullVersion)
  const held = async (): Promise<OmnidDeployResult> => {
    const { cleared, ...refusal } = await omnidActivationFenceRefusal(options, 'update')
    // Retry one cleared abandoned fence; repeated abandonment must surface to the caller.
    if (cleared && retryClearedFence) {
      return deployOmnid(
        {
          ...input,
          preRead: undefined,
          sameVersionFencedByCaller: undefined,
          target,
          localOmnidDir: options.localOmnidDir
        },
        false
      )
    }
    return { outcome: 'installed-not-activated', fullVersion, ...refusal }
  }
  // Refuse before upload, then re-read both admission inputs under fence.
  const preUploadRecord = options.preRead?.record ?? (await readOmnidActivationRecord(options))
  const censusRecord = options.censusRecord ?? preUploadRecord
  // An unanswered probe only skips this shortcut; lock acquisition still arbitrates.
  if (
    !options.preRead?.fenceOpen &&
    (await omnidActivationFenceExists(options).catch(() => false))
  ) {
    return held()
  }

  const installed = await installOmnidBundle(options, fullVersion, remoteDir)
  if (options.sameVersionFencedByCaller && preUploadRecord.active === fullVersion) {
    return { outcome: 'already-active', fullVersion }
  }

  const result = await logOmnidActivationOutcome(
    `update to ${fullVersion}`,
    () =>
      withOmnidActivationLock(
        options,
        (lock) =>
          activateInstalledOmnid({ ...options, censusRecord }, fullVersion, remoteDir, lock),
        held
      ),
    ['installed-and-activated', 'already-active']
  )
  return installed === 'uploaded' && result.outcome === 'installed-not-activated'
    ? { ...result, freshlyInstalled: true }
    : result
}
