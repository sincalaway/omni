import { randomUUID } from 'node:crypto'
import { OMNID_NODE_RUNTIME_IDENTITY } from '../../../shared/remote-runtime/omnid-distribution/omnid-node-runtime-identity'
import { OMNID_NODE_RUNTIME_MARKER_FILENAME } from '../../../shared/remote-runtime/omnid-distribution/omnid-artifacts'
import {
  OMNID_PROFILE_PREFLIGHT_FLAG,
  OMNID_PROFILE_PREFLIGHT_TIMEOUT_MS,
  parseOmnidProfilePreflight,
  type OmnidProfilePreflightResponse
} from '../../../shared/remote-runtime/omnid-distribution/omnid-profile-preflight'
import { assertPosixOmnidHost } from './omnid-remote-host-support'
import {
  omnidWindowsNodeCommandLine,
  omnidWindowsSlotOpCommand,
  readOmnidWindowsEncodedAnswer
} from './omnid-remote-windows-node'
import { readWindowsOmnidSlotEntry } from './omnid-remote-launch-windows'
import { OMNID_WINDOWS_RUNTIME_MARKER } from '../host-state/omnid-windows-host-script'
import { omnidNodeSlotRuntimeCommand, selectOmnidSlotEntryCommand } from './omnid-remote-runtime'
import { execCommand, isSshCommandExitError } from '../../ssh/remote-exec/remote-exec-command'
import { SYSTEM_SSH_TRANSPORT_EXIT_CODE } from '../../ssh/system-transport/system-ssh-operation-lifecycle'
import { errorMessage } from '../../../shared/errors/error-message'
import { quotePosixShell } from '../../../shared/shell/launch/shell-argument-quoting'
import {
  isWindowsRemoteHost,
  joinRemotePath,
  type RemoteHostPlatform
} from '../../ssh/remote-host/ssh-remote-platform'
import type { OmnidHostTransport } from './omnid-host-transport'

/** The preflight timed out or lost its channel before the host answered, so it proves nothing about the host. */
export class OmnidPreflightUnansweredError extends Error {
  constructor(cause: unknown) {
    super(errorMessage(cause), { cause })
    this.name = 'OmnidPreflightUnansweredError'
  }
}

export function omnidProfilePreflightCommand(
  host: RemoteHostPlatform,
  directory: string,
  nonce: string,
  probeDaemonsUnder?: string
): string {
  assertPosixOmnidHost(host)
  // New candidates always use pinned Node; host Node fallback could mask an incomplete slot.
  const marker = quotePosixShell(
    joinRemotePath(host, directory, OMNID_NODE_RUNTIME_MARKER_FILENAME)
  )
  const launch = [
    'OMNI_BACKGROUND_LAUNCH=1',
    '"$omnid_runtime"',
    '"$omnid_entry"',
    OMNID_PROFILE_PREFLIGHT_FLAG,
    quotePosixShell(nonce),
    ...(probeDaemonsUnder === undefined ? [] : [quotePosixShell(probeDaemonsUnder)])
  ].join(' ')
  return `[ -e ${marker} ] || exit 78; ${omnidNodeSlotRuntimeCommand(host, directory)}${selectOmnidSlotEntryCommand(host, directory)}; ${launch}`
}

/** Qualify the candidate; given the served data root, it also names the daemon generations alive there. */
export async function preflightInstalledOmnid(options: {
  conn: OmnidHostTransport
  host: RemoteHostPlatform
  remoteInstallDir: string
  probeDaemonsUnder?: string
  fullVersion: string
  signal?: AbortSignal
}): Promise<OmnidProfilePreflightResponse> {
  const nonce = randomUUID()
  const command = isWindowsRemoteHost(options.host)
    ? await windowsOmnidProfilePreflightCommand(options, nonce)
    : omnidProfilePreflightCommand(
        options.host,
        options.remoteInstallDir,
        nonce,
        options.probeDaemonsUnder
      )
  const output = await execPreflightCommand(options.conn, command, {
    signal: options.signal,
    timeoutMs: OMNID_PROFILE_PREFLIGHT_TIMEOUT_MS,
    wrapCommand: !isWindowsRemoteHost(options.host)
  })
  return parseOmnidProfilePreflight(output, nonce, OMNID_NODE_RUNTIME_IDENTITY, options.fullVersion)
}

async function execPreflightCommand(
  conn: OmnidHostTransport,
  command: string,
  options: NonNullable<Parameters<typeof execCommand>[2]>
): Promise<string> {
  const systemSsh = conn.usesSystemSshTransport?.() === true
  try {
    return await execCommand(conn, command, options)
  } catch (error) {
    // Only the remote command's own exit is the host's answer; OpenSSH exits 255 for itself.
    const hostExited =
      isSshCommandExitError(error) &&
      !(systemSsh && error.exitCode === SYSTEM_SSH_TRANSPORT_EXIT_CODE)
    if (hostExited || options.signal?.aborted) {
      throw error
    }
    throw new OmnidPreflightUnansweredError(error)
  }
}

// Windows uses plain argv; omnid opens no window and needs no background-launch environment.
async function windowsOmnidProfilePreflightCommand(
  options: {
    conn: OmnidHostTransport
    host: RemoteHostPlatform
    remoteInstallDir: string
    probeDaemonsUnder?: string
    signal?: AbortSignal
  },
  nonce: string
): Promise<string> {
  const { host, remoteInstallDir } = options
  const slotAnswer = await execPreflightCommand(
    options.conn,
    omnidWindowsSlotOpCommand(host, remoteInstallDir, 'slot-runtime', [remoteInstallDir]),
    { signal: options.signal, wrapCommand: false }
  )
  const runtime = readOmnidWindowsEncodedAnswer(slotAnswer, OMNID_WINDOWS_RUNTIME_MARKER)
  if (!runtime) {
    throw new Error('The Windows host did not name the runtime this omnid slot needs.')
  }
  return omnidWindowsNodeCommandLine(runtime, [
    readWindowsOmnidSlotEntry(slotAnswer, host, remoteInstallDir),
    OMNID_PROFILE_PREFLIGHT_FLAG,
    nonce,
    ...(options.probeDaemonsUnder === undefined ? [] : [options.probeDaemonsUnder])
  ])
}
