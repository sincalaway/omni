import { resolveEnvironment } from '../../../shared/remote-runtime/host-store/runtime-environment-store'
import {
  isOmnidUncountedTerminalsDeferral,
  OMNID_UPDATE_TERMINALS_RUNNING_CODE
} from '../../../shared/remote-runtime/omnid-lifecycle/omnid-managed-runtime'
import {
  getOmnidSshDeployment,
  type KnownRuntimeEnvironment,
  type OmnidSshDeploymentLink
} from '../../../shared/remote-runtime/host-catalog/runtime-environments'
import { getManagedOmnidFenceEnvironmentId } from '../../../shared/remote-runtime/ssh/managed-omnid-ssh-owner'
import type { ServeReadiness } from '../../server/serve-readiness'
import { computeLocalOmnidBuildHash } from '../install/omnid-local-build-hash'

import type { OmnidHostTarget } from '../install/omnid-host-transport'
import type { OmnidActivationRecord } from '../activation/omnid-activation-record'
import {
  admitConfirmedIncumbent,
  admitOmnidRecordForIntent,
  type OmnidUpdateIntent
} from './omnid-managed-update-decision'
import {
  type OmnidTerminalCensus,
  UNVERIFIABLE_OMNID_TERMINAL_CENSUS
} from '../../../shared/remote-runtime/omnid-lifecycle/omnid-terminal-census'
import { probeActiveOmnidReadiness } from '../activation/omnid-active-readiness'
import { resolveOmnidRemoteContext, type OmnidRemoteContext } from '../install/omnid-remote-context'
import { OMNID_INSTALL_MODEL } from '../install/remote-install-model'
import { computeRemoteInstallDir } from '../install/remote-versioned-install'
import {
  getSshConnectionManager,
  getSshTargetRegistryStore
} from '../../ssh/targets/ssh-target-registry'

const OMNID_BIND_HOST = '127.0.0.1'

// Pinned slots must fail on absent markers rather than silently use host Node.
const MANAGED_OMNID_LEGACY_NODE_PATH = ''

export function requireManagedOmnidInfrastructure() {
  const targetStore = requireManagedOmnidTargetStore()
  const connectionManager = getSshConnectionManager()
  if (!connectionManager) {
    throw new Error('SSH is unavailable on this client; this host’s Omni server is unverifiable.')
  }
  return { connectionManager, targetStore, claims: targetStore.getOmnidRuntimeClaims() }
}

export function requireManagedOmnidTargetStore() {
  const targetStore = getSshTargetRegistryStore()
  if (!targetStore) {
    throw new Error('SSH target state is unavailable; this host’s Omni server is unverifiable.')
  }
  return targetStore
}

export async function requireManagedOmnidEnvironment(
  userDataPath: string,
  selector: string
): Promise<{ environment: KnownRuntimeEnvironment; deployment: OmnidSshDeploymentLink }> {
  const environment = await resolveEnvironment(userDataPath, selector)
  const deployment = getOmnidSshDeployment(environment)
  if (!deployment || environment.connectionDependency !== 'ssh-tunnel') {
    throw new Error('This server is not managed through an omnid SSH deployment.')
  }
  return { environment, deployment }
}

export async function resolveLinkedOmnidContext(
  environment: KnownRuntimeEnvironment,
  deployment: OmnidSshDeploymentLink,
  signal?: AbortSignal
): Promise<OmnidRemoteContext> {
  const { connectionManager, targetStore } = requireManagedOmnidInfrastructure()
  const target = targetStore.getTarget(deployment.sshTargetId)
  if (
    !target ||
    target.generation !== deployment.sshTargetGeneration ||
    getManagedOmnidFenceEnvironmentId(target) !== environment.id
  ) {
    throw new Error('The SSH registration for this host’s Omni server is no longer valid.')
  }
  const connection = await connectionManager.connect(target)
  return resolveOmnidRemoteContext(target, connection, signal)
}

export function managedOmnidSlot(
  context: OmnidRemoteContext<OmnidHostTarget>,
  port: number,
  signal?: AbortSignal
) {
  return {
    conn: context.connection,
    host: context.host,
    remoteHome: context.remoteHome,
    nodePath: MANAGED_OMNID_LEGACY_NODE_PATH,
    userDataDir: context.userDataDir,
    bindHost: OMNID_BIND_HOST,
    port,
    signal
  }
}

export function managedOmnidInstallDir(
  context: OmnidRemoteContext<OmnidHostTarget>,
  version: string
): string {
  return computeRemoteInstallDir(
    OMNID_INSTALL_MODEL,
    context.remoteHome,
    version,
    context.host.pathFlavor
  )
}

/** Accept readiness only from the build this client holds. */
export function probeManagedOmnidReadiness(
  context: OmnidRemoteContext<OmnidHostTarget>,
  localOmnidDir: string,
  fullVersion: string,
  signal?: AbortSignal
): Promise<ServeReadiness> {
  return probeActiveOmnidReadiness(
    {
      conn: context.connection,
      host: context.host,
      remoteInstallDir: managedOmnidInstallDir(context, fullVersion),
      signal
    },
    { buildHash: computeLocalOmnidBuildHash(localOmnidDir), fullVersion }
  )
}

export function managedOmnidDeployPolicy(
  context: Pick<OmnidRemoteContext<OmnidHostTarget>, 'activationRecord'>,
  appVersion: string,
  intent: OmnidUpdateIntent,
  /** Update anyway's confirmed incumbent: a build activated since then is refused. */
  confirmed?: { incumbentVersion: string | null }
): {
  census: OmnidTerminalCensus
  recountCensus: () => Promise<OmnidTerminalCensus>
  releaseIncumbentAdmission: () => Promise<void>
  censusRecord: OmnidActivationRecord
  admitRecord: (record: OmnidActivationRecord, candidateVersion: string) => string | null
} {
  // Only the active daemon can count sessions; guessing zero risks restarting live terminals.
  const census: OmnidTerminalCensus = context.activationRecord.active
    ? UNVERIFIABLE_OMNID_TERMINAL_CENSUS
    : { liveSessions: 0, startedSinceActivation: 0, daemonProtocolVersion: null }
  return {
    census,
    recountCensus: async () => census,
    releaseIncumbentAdmission: async () => {},
    censusRecord: context.activationRecord,
    // Only the fenced read can reject newer migrated state or rolled-back builds on this unlinked path.
    admitRecord: confirmed
      ? admitConfirmedIncumbent(
          admitOmnidRecordForIntent(intent, appVersion),
          confirmed.incumbentVersion
        )
      : admitOmnidRecordForIntent(intent, appVersion)
  }
}

// Force can override live terminal counts, and an answered uncounted census once the planner proves no daemon is running.
export function isForceableOmnidDeferral(deferral: { code: string; forceable?: true }): boolean {
  return (
    deferral.code === OMNID_UPDATE_TERMINALS_RUNNING_CODE ||
    (deferral.forceable === true && isOmnidUncountedTerminalsDeferral(deferral.code))
  )
}
