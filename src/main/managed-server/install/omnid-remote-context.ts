import type { NodeRuntimeTarget } from '../../../shared/node-runtime/node-runtime-pin'
import type { SshTarget } from '../../../shared/remote-runtime/ssh/ssh-types'
import type { OmnidActivationRecord } from '../activation/omnid-activation-record'
import { readOmnidActivationRecord } from '../activation/omnid-activation-record-store'
import { resolveOmnidRuntimeTarget } from '../lifecycle/omnid-runtime-target'
import { LINUX_LIBC_FIRST_PROBE } from '../../node-runtime/linux-libc-probe'
import { execCommand } from '../../ssh/remote-exec/remote-exec-command'
import { prepareWindowsOmnidHost } from '../host-state/omnid-windows-host-preparation'
import {
  isWslOmnidHostTarget,
  type OmnidHostTarget,
  type OmnidHostTransport
} from './omnid-host-transport'
import {
  decideOmnidMachineHome,
  omnidMachineDataRoot,
  omnidMachineHomeDir,
  omnidMachineHomeProbeCommand,
  omnidMachineOwnershipUnresolvedMessage,
  parseOmnidMachineHomeProbe
} from '../host-state/omnid-machine-home'
import {
  omnidMachineClaimCommand,
  readOmnidMachineClaimAnswer
} from '../host-state/omnid-machine-claim-command'
import { execOmnidRemote, type OmnidRemoteExecTarget } from './omnid-remote-runtime-control'
import { readRemoteHomeCommand } from '../../ssh/remote-exec/ssh-remote-commands'
import { quotePosixShell } from '../../../shared/shell/launch/shell-argument-quoting'
import {
  isWindowsRemoteHost,
  joinRemotePath,
  normalizeRemoteHome,
  validateRemoteHome,
  type RemoteHostPlatform
} from '../../ssh/remote-host/ssh-remote-platform'
import { detectRemoteHostPlatform } from '../../ssh/remote-host/ssh-remote-platform-detection'
import { OmnidHostUnsupportedError } from '../../omnid/diagnostics/omnid-host-unavailable'
import { rememberSshHostPlatform } from '../../ssh/remote-host/ssh-host-platform-memo'

/** Default SSH generic retains compatibility with lifecycle consumers requiring SSH-only fields. */
export type OmnidRemoteContext<Target extends OmnidHostTarget = SshTarget> = {
  activationRecord: OmnidActivationRecord
  /** Select a compatible runtime when host glibc is below the default pin's floor. */
  serverTarget: NodeRuntimeTarget
  connection: OmnidHostTransport
  host: RemoteHostPlatform
  /** Login or machine-specific home for shared-home isolation; userDataDir must follow the same owner. */
  remoteHome: string
  target: Target
  userDataDir: string
}

export async function resolveOmnidRemoteContext<Target extends OmnidHostTarget = SshTarget>(
  target: Target,
  connection: OmnidHostTransport,
  signal?: AbortSignal,
  detectedHost?: RemoteHostPlatform,
  /**
   * Facts the caller already read on this host. `loginHome` serves only login-home placement;
   * `firstLibcProbeOutput` answers the libc probe's first command, whose fallbacks still run.
   */
  known: {
    loginHome?: string
    firstLibcProbeOutput?: string
    /** Replaces the plain activation record read; WSL reads its connect snapshot here. */
    readActivationRecord?: (
      target: OmnidRemoteExecTarget & { remoteHome: string; userDataDir: string }
    ) => Promise<OmnidActivationRecord>
  } = {}
): Promise<OmnidRemoteContext<Target>> {
  const host = detectedHost ?? (await detectRemoteHostPlatform(connection, { signal }))
  if (!host) {
    throw new OmnidHostUnsupportedError(
      isWslOmnidHostTarget(target)
        ? 'Omni’s server doesn’t support this WSL distro’s platform. Use an x64 or arm64 Linux distro.'
        : 'Omni’s server doesn’t support this SSH host’s platform.'
    )
  }
  const remote = { conn: connection, host, signal }
  const { omnidHome: remoteHome, userDataDir } = await resolveOmnidMachineHome(
    remote,
    !isWslOmnidHostTarget(target),
    known.loginHome
  )
  let firstLibcProbeOutput = known.firstLibcProbeOutput
  const serverTarget = await resolveOmnidRuntimeTarget({
    conn: connection,
    host,
    signal,
    ...(firstLibcProbeOutput === undefined
      ? {}
      : {
          exec: async (command: string) => {
            if (command === LINUX_LIBC_FIRST_PROBE && firstLibcProbeOutput !== undefined) {
              const output = firstLibcProbeOutput
              firstLibcProbeOutput = undefined
              return output
            }
            // The fallbacks run exactly as the default exec would.
            return execCommand(connection, command, { signal })
          }
        })
  })
  if (!isWslOmnidHostTarget(target)) {
    rememberSshHostPlatform(target.id, host, serverTarget)
  }
  if (isWindowsRemoteHost(host)) {
    // Prepare pinned Node before even reading activation state on Windows.
    await prepareWindowsOmnidHost({
      conn: connection,
      host,
      remoteHome,
      serverTarget,
      signal
    })
  }
  const activationRecord = await (known.readActivationRecord ?? readOmnidActivationRecord)({
    ...remote,
    remoteHome,
    userDataDir
  })
  return {
    activationRecord,
    serverTarget,
    connection,
    host,
    remoteHome,
    target,
    userDataDir
  }
}

/** Resolve per-machine state for shared POSIX homes; Windows and WSL retain login-home placement. */
export async function resolveOmnidMachineHome(
  remote: OmnidRemoteExecTarget,
  keyByMachine: boolean,
  knownLoginHome?: string
): Promise<{ loginHome: string; omnidHome: string; userDataDir: string }> {
  const { host } = remote
  if (!keyByMachine || isWindowsRemoteHost(host)) {
    const loginHome = normalizeRemoteHome(
      knownLoginHome ?? (await execOmnidRemote(remote, readRemoteHomeCommand(host))),
      host
    )
    if (!validateRemoteHome(loginHome, host)) {
      throw new Error(`Remote home is not a valid path: ${loginHome.slice(0, 100)}`)
    }
    return {
      loginHome,
      omnidHome: loginHome,
      userDataDir: joinRemotePath(host, loginHome, '.omni')
    }
  }
  const probe = parseOmnidMachineHomeProbe(
    await execOmnidRemote(remote, omnidMachineHomeProbeCommand(host)),
    host
  )
  const { loginHome } = probe
  let decision = decideOmnidMachineHome(probe, host)
  if (decision.kind === 'unresolved') {
    throw new Error(
      omnidMachineOwnershipUnresolvedMessage(
        decision.machineKey,
        probe.identity?.hostname ?? null,
        decision.cause
      )
    )
  }
  if (decision.kind === 'claim') {
    const won = readOmnidMachineClaimAnswer(
      await execOmnidRemote(remote, omnidMachineClaimCommand(host, loginHome, decision.machineKey))
    )
    if (won.state !== 'present') {
      throw new Error(won.message)
    }
    decision =
      won.machineKey === decision.machineKey
        ? { kind: 'login-home' }
        : { kind: 'machine-home', machineKey: decision.machineKey }
  }
  if (decision.kind === 'login-home') {
    return {
      loginHome,
      omnidHome: loginHome,
      userDataDir: joinRemotePath(host, loginHome, '.omni')
    }
  }
  const omnidHome = omnidMachineHomeDir(host, loginHome, decision.machineKey)
  await execOmnidRemote(remote, `umask 077; mkdir -p ${quotePosixShell(omnidHome)}`)
  return {
    loginHome,
    omnidHome,
    userDataDir: omnidMachineDataRoot(host, loginHome, decision.machineKey)
  }
}
