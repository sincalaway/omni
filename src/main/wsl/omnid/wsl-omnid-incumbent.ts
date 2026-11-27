/** E1: open a temporary bridge for incumbent census before activation. Unproven state is unverifiable, never zero; WSL has no standing deploy tunnel. */
import { pairedRuntimeConnectionFromOffer } from '../../../shared/remote-runtime/pairing/paired-runtime-connection'
import { parsePairingCode } from '../../../shared/remote-runtime/pairing/pairing'
import type { PairingOffer } from '../../../shared/remote-runtime/pairing/mobile-relay-pairing-offer'
import { OMNID_MANAGED_REMOTE_PORT } from '../../../shared/remote-runtime/omnid-lifecycle/omnid-managed-runtime'
import {
  type OmnidTerminalCensus,
  UNVERIFIABLE_OMNID_TERMINAL_CENSUS
} from '../../../shared/remote-runtime/omnid-lifecycle/omnid-terminal-census'
import type { ServeReadiness } from '../../server/serve-readiness'
import { probeActiveOmnidReadiness } from '../../managed-server/activation/omnid-active-readiness'
import { omnidBoundPort } from '../../managed-server/lifecycle/omnid-managed-bound-port'
import { managedOmnidInstallDir } from '../../managed-server/lifecycle/omnid-managed-runtime-context'
import { wakeStoppedManagedOmnid } from '../../managed-server/lifecycle/omnid-managed-wake'
import type { OmnidRemoteContext } from '../../managed-server/install/omnid-remote-context'
import type { OmnidSlotOptions } from '../../managed-server/activation/omnid-recovery-slot'
import { readRemoteOmnidBuildHash } from '../../managed-server/install/omnid-remote-build-hash'
import {
  requestOmnidTerminalCensus,
  type OmnidTerminalCensusRequestOptions
} from '../../managed-server/lifecycle/omnid-terminal-census-client'
import { updateTerminalCounts } from '../../managed-server/activation/omnid-fenced-stop'
import { tunneledOmnidPairingCode } from '../../managed-server/lifecycle/omnid-tunneled-pairing'
import type { StartedPortForward } from '../../ssh/port-forwarding/ssh-port-forward-provider'
import type { OmnidHostTransport } from '../../managed-server/install/omnid-host-transport'
import type { WslOmnidHostTarget } from './wsl-omnid-host-target'
import { listenWslOmnidStdioBridge } from './wsl-omnid-stdio-bridge'

export type WslOmnidIncumbent = {
  census: OmnidTerminalCensus
  /** The incumbent's proven readiness; null when it could not be started or proven. */
  readiness: ServeReadiness | null
  /** Recount without wake and close terminal admission before activation stops the incumbent; unreadable never means zero. */
  recount: () => Promise<OmnidTerminalCensus>
  /** Reopens the admission `recount` closed, when the incumbent keeps running. */
  releaseAdmission: () => Promise<void>
}

type IncumbentArgs = {
  context: OmnidRemoteContext<WslOmnidHostTarget>
  slot: OmnidSlotOptions
  /** This desktop's enrolled pairing; null before its first pairing. */
  paired?: PairingOffer | null
}

const UNREADABLE: WslOmnidIncumbent = {
  census: UNVERIFIABLE_OMNID_TERMINAL_CENSUS,
  readiness: null,
  recount: async () => UNVERIFIABLE_OMNID_TERMINAL_CENSUS,
  releaseAdmission: async () => {}
}

export type WslOmnidIncumbentDependencies = {
  wake: typeof wakeStoppedManagedOmnid
  probe: typeof probeActiveOmnidReadiness
  readBuildHash: typeof readRemoteOmnidBuildHash
  listen: (
    transport: OmnidHostTransport,
    remotePort: number,
    target: WslOmnidHostTarget
  ) => Promise<StartedPortForward>
  census: typeof requestOmnidTerminalCensus
}

const DEFAULT_DEPENDENCIES: WslOmnidIncumbentDependencies = {
  wake: wakeStoppedManagedOmnid,
  probe: probeActiveOmnidReadiness,
  readBuildHash: readRemoteOmnidBuildHash,
  listen: (transport, remotePort, target) =>
    listenWslOmnidStdioBridge(transport, {
      environmentId: target.id,
      distro: target.distro,
      remotePort,
      localPort: 0,
      label: `Omni server in WSL: ${target.label} (update check)`
    }),
  census: requestOmnidTerminalCensus
}

/** Wake reboot/idle-stopped incumbent, census its daemon, then close the temporary bridge before returning. */
export async function readWslOmnidIncumbent(
  args: IncumbentArgs,
  dependencies: WslOmnidIncumbentDependencies = DEFAULT_DEPENDENCIES
): Promise<WslOmnidIncumbent> {
  const record = args.context.activationRecord
  const activatedAt = record.activatedAt ? Date.parse(record.activatedAt) : Number.NaN
  if (!record.active || !Number.isFinite(activatedAt) || activatedAt < 0) {
    return UNREADABLE
  }
  let readiness: ServeReadiness
  try {
    const wake = await dependencies.wake(args.slot)
    if (wake.outcome === 'started') {
      readiness = wake.readiness
    } else if (wake.outcome === 'serving') {
      const remoteInstallDir = managedOmnidInstallDir(args.context, record.active)
      readiness = await dependencies.probe(
        { ...args.slot, remoteInstallDir },
        {
          buildHash: await dependencies.readBuildHash(args.slot, remoteInstallDir),
          fullVersion: record.active
        }
      )
    } else {
      return UNREADABLE
    }
  } catch {
    return UNREADABLE
  }
  const counts = updateTerminalCounts((options) =>
    countIncumbentTerminals(args, readiness, activatedAt, dependencies, options)
  )
  return {
    census: await counts.countFirst(),
    readiness,
    recount: counts.recountCensus,
    releaseAdmission: counts.releaseIncumbentAdmission
  }
}

async function countIncumbentTerminals(
  args: IncumbentArgs,
  readiness: ServeReadiness,
  activatedAt: number,
  dependencies: WslOmnidIncumbentDependencies,
  options: OmnidTerminalCensusRequestOptions
): Promise<OmnidTerminalCensus> {
  let forward: StartedPortForward | null = null
  try {
    forward = await dependencies.listen(
      args.slot.conn,
      omnidBoundPort(readiness) ?? OMNID_MANAGED_REMOTE_PORT,
      args.context.target
    )
    // Use enrolled grants; startup offers would enroll a fresh device on every census.
    const offer = parsePairingCode(
      tunneledOmnidPairingCode(readiness, forward.entry.localPort, args.paired)
    )
    if (!offer) {
      return UNVERIFIABLE_OMNID_TERMINAL_CENSUS
    }
    return await dependencies.census(
      pairedRuntimeConnectionFromOffer(offer),
      activatedAt,
      undefined,
      options
    )
  } catch {
    return UNVERIFIABLE_OMNID_TERMINAL_CENSUS
  } finally {
    await forward?.close().catch(() => {})
  }
}
