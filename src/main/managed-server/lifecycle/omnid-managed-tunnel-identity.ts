// Open forwards prove no identity; require an authenticated status call from the pinned server.
import { parsePairingCode } from '../../../shared/remote-runtime/pairing/pairing'
import {
  pairedRuntimeConnectionFromOffer,
  type PairedRuntimeConnection
} from '../../../shared/remote-runtime/pairing/paired-runtime-connection'
import { OMNID_MANAGED_REMOTE_PORT } from '../../../shared/remote-runtime/omnid-lifecycle/omnid-managed-runtime'
import {
  isRecoverableRemoteRuntimeConnectionError,
  toRemoteRuntimeClientErrorLike
} from '../../../shared/remote-runtime/remote-runtime-client-error-classification'
import { RemoteRuntimeClientError } from '../../../shared/remote-runtime/remote-runtime-client-error'
import {
  getPreferredPairedRuntimeConnection,
  type KnownRuntimeEnvironment
} from '../../../shared/remote-runtime/host-catalog/runtime-environments'
import { verifyRuntimePairingIdentity } from '../../runtime/hosts/identity/runtime-environment-identity-verification'
import type { ServeReadiness } from '../../server/serve-readiness'
import { omnidBoundPort } from './omnid-managed-bound-port'
import { tunneledOmnidPairingCode } from './omnid-tunneled-pairing'
import { OmnidManagedPairingRepairFailedError } from './omnid-managed-pairing-repair-failure'
import { quotePosixShellUnlessPlain } from '../../../shared/shell/launch/shell-argument-quoting'
import { RUNTIME_SERVER_REPLACED_STATUS_CODE } from '../../../shared/remote-runtime/host-status/runtime-host-status'

/** Unreachable proves no identity; unpaired is a refusal sealed by the pinned server key. */
export type OmnidTunnelIdentity =
  | { verdict: 'verified' }
  | { verdict: 'foreign' | 'unreachable' | 'unpaired'; detail: string }

export const OMNID_IDENTITY_MISMATCH_CODE = 'omnid_identity_mismatch'

/** `foreign-port`: another process answered; `replaced-server`: the host's own slot serves another key. */
export type OmnidIdentityMismatchKind = 'foreign-port' | 'replaced-server'

export class OmnidManagedIdentityError extends Error {
  readonly code = OMNID_IDENTITY_MISMATCH_CODE
  private constructor(
    readonly kind: OmnidIdentityMismatchKind,
    explanation: string,
    detail: string
  ) {
    super(`${OMNID_IDENTITY_MISMATCH_CODE}: ${explanation}: ${detail}`)
    this.name = 'OmnidManagedIdentityError'
  }

  static foreignPort(remotePort: number, detail: string): OmnidManagedIdentityError {
    return new OmnidManagedIdentityError(
      'foreign-port',
      `the server on remote port ${remotePort} is not this host’s Omni server ` +
        '(another Omni may be using that port)',
      detail
    )
  }

  /** SSH access alone can't re-pin a different server key, so only the user can re-pair. */
  static replacedServer(
    environment: { id: string; name: string },
    detail: string
  ): OmnidManagedIdentityError {
    const environmentName = environment.name
    // Why the id: a name is free text, so pasting it into a shell could expand or pick another server.
    const selector = quotePosixShellUnlessPlain(environment.id)
    return new OmnidManagedIdentityError(
      'replaced-server',
      `${environmentName} is not the Omni server this desktop paired with (Omni now connects ` +
        'to the host as a different SSH user, or the server was reinstalled), so reconnecting ' +
        `won’t restore access. To pair with the host’s current server, open the ⋯ menu on ` +
        `${environmentName} in Settings › Remote Omni Servers and choose Forget… (or run ` +
        `\`omni environment forget --environment ${selector} --yes\`), then click ` +
        'Connect on the SSH host',
      detail
    )
  }
}

/** Status code of a refusal automatic retries can't clear (the pairing must change); null otherwise. */
export function managedOmnidRefusalNeedingUserCode(error: unknown): string | null {
  if (error instanceof OmnidManagedIdentityError && error.kind === 'replaced-server') {
    return RUNTIME_SERVER_REPLACED_STATUS_CODE
  }
  return error instanceof OmnidManagedPairingRepairFailedError ? 'unauthorized' : null
}

export const OMNID_PAIRING_REJECTED_CODE = 'omnid_pairing_rejected'

export class OmnidManagedPairingRejectedError extends Error {
  readonly code = OMNID_PAIRING_REJECTED_CODE
  constructor(detail: string) {
    super(
      `${OMNID_PAIRING_REJECTED_CODE}: this host’s Omni server no longer accepts ` +
        `this desktop's pairing (its saved devices were reset, or this desktop was removed ` +
        `there), so reconnecting alone won't restore access: ${detail}`
    )
    this.name = 'OmnidManagedPairingRejectedError'
  }
}

export function omnidIdentityRefusal(
  remotePort: number,
  identity: Exclude<OmnidTunnelIdentity, { verdict: 'verified' }>
): Error {
  return identity.verdict === 'unpaired'
    ? new OmnidManagedPairingRejectedError(identity.detail)
    : OmnidManagedIdentityError.foreignPort(remotePort, identity.detail)
}

// Key rejection closes the socket instead of returning a status reply.
const FOREIGN_CLOSE_CODES = new Set([4001, 4003])

export function classifyOmnidTunnelIdentityFailure(error: unknown): OmnidTunnelIdentity {
  const detail = error instanceof Error ? error.message : String(error)
  // Only sealed access-grant refusals prove the pinned server answered.
  if (
    error instanceof RemoteRuntimeClientError &&
    error.code === 'unauthorized' &&
    error.pairingStage === 'access-grant'
  ) {
    return { verdict: 'unpaired', detail }
  }
  if (error instanceof RemoteRuntimeClientError && FOREIGN_CLOSE_CODES.has(error.closeCode ?? 0)) {
    return { verdict: 'foreign', detail }
  }
  return isRecoverableRemoteRuntimeConnectionError(toRemoteRuntimeClientErrorLike(error))
    ? { verdict: 'unreachable', detail }
    : { verdict: 'foreign', detail }
}

export async function verifyOmnidPairingIdentity(
  connection: PairedRuntimeConnection,
  expected: Pick<KnownRuntimeEnvironment, 'runtimeId' | 'pairedDeviceId'>
): Promise<OmnidTunnelIdentity> {
  try {
    await verifyRuntimePairingIdentity(connection, expected)
    return { verdict: 'verified' }
  } catch (error) {
    return classifyOmnidTunnelIdentityFailure(error)
  }
}

export function verifyManagedOmnidTunnelIdentity(
  environment: KnownRuntimeEnvironment
): Promise<OmnidTunnelIdentity> {
  if (!environment.omnidDeployment) {
    return Promise.resolve({ verdict: 'verified' })
  }
  // Runtime/device IDs can change or become stale; pinned-key handshake and token acceptance prove identity.
  return verifyOmnidPairingIdentity(getPreferredPairedRuntimeConnection(environment), {
    runtimeId: null
  })
}

/** Fresh deploys have no saved pairing; reread readiness after foreign answers to follow port changes. */
export function deployedOmnidTunnelChecks(
  initial: ServeReadiness,
  rereadReadiness: () => Promise<ServeReadiness>
) {
  let readiness = initial
  return {
    readiness: () => readiness,
    remotePort: omnidBoundPort(initial) ?? OMNID_MANAGED_REMOTE_PORT,
    rereadRemotePort: async () => {
      readiness = await rereadReadiness()
      return omnidBoundPort(readiness) ?? OMNID_MANAGED_REMOTE_PORT
    },
    verify: async (localPort: number): Promise<OmnidTunnelIdentity> => {
      const pairing = parsePairingCode(tunneledOmnidPairingCode(readiness, localPort))
      return pairing
        ? verifyOmnidPairingIdentity(pairedRuntimeConnectionFromOffer(pairing), {
            runtimeId: readiness.runtimeId || null
          })
        : { verdict: 'foreign', detail: 'This host’s Omni server published an invalid pairing.' }
    }
  }
}
