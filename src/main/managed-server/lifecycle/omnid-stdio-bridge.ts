import {
  OmnidHostUnsupportedError,
  OmnidStdioBridgeUnavailableError
} from '../../omnid/diagnostics/omnid-host-unavailable'
import { resolveOmnidRemoteContext } from '../install/omnid-remote-context'
import { omnidWindowsHomeOpCommand } from '../install/omnid-remote-windows-node'
import {
  omnidBashStdioBridgeCommand,
  omnidPosixStdioBridgeCommand,
  type OmnidStdioBridgeMode
} from './omnid-stdio-bridge-script'
import { OmnidStdioBridgeDecoder, type OmnidStdioBridgeSignal } from './omnid-stdio-bridge-stream'
import { isWslOmnidHostTarget, type OmnidHostTransport } from '../install/omnid-host-transport'
import type { RemoteCommandChannel } from '../install/remote-install-transport'
import { isWindowsRemoteHost } from '../../ssh/remote-host/ssh-remote-platform'
import { detectRemoteHostPlatform } from '../../ssh/remote-host/ssh-remote-platform-detection'

export type OmnidStdioBridge = {
  command: string
  mode: OmnidStdioBridgeMode
  wrapCommand: boolean
}

const OMNID_STDIO_BRIDGE_CHECK_TIMEOUT_MS = 20_000
const MAX_STDERR_TAIL_CHARS = 2_000
// POSIX shells and cmd.exe report a command they cannot find with these.
const COMMAND_NOT_FOUND_EXITS: ReadonlySet<number | null> = new Set([127, 9009])

export async function resolveOmnidStdioBridge(
  conn: OmnidHostTransport,
  port: number
): Promise<OmnidStdioBridge> {
  // WSL deploy already proved a POSIX Linux host; avoid redundant probing.
  if (isWslOmnidHostTarget(conn.getTarget())) {
    return { command: omnidBashStdioBridgeCommand(port), mode: 'raw', wrapCommand: true }
  }
  const host = await detectRemoteHostPlatform(conn)
  if (!host) {
    throw new OmnidHostUnsupportedError('Omni’s server doesn’t support this SSH host’s platform.')
  }
  if (!isWindowsRemoteHost(host)) {
    return { command: omnidPosixStdioBridgeCommand(port), mode: 'raw', wrapCommand: true }
  }
  const target = conn.getTarget()
  // Stage this client's pinned node.exe/script because app updates may change them.
  const context = await resolveOmnidRemoteContext(target, conn, undefined, host)
  return {
    command: omnidWindowsHomeOpCommand(host, context.remoteHome, 'stdio-bridge', [String(port)]),
    mode: 'base64',
    wrapCommand: host.commandDialect !== 'powershell'
  }
}

export function openOmnidStdioBridgeChannel(
  conn: OmnidHostTransport,
  bridge: OmnidStdioBridge
): Promise<RemoteCommandChannel> {
  return conn.exec(bridge.command, { wrapCommand: bridge.wrapCommand })
}

function closeQuietly(channel: RemoteCommandChannel): void {
  try {
    channel.close()
  } catch {}
}

/** Any sentinel proves the bridge executable, even if omnid refuses connection. Only reported command-not-found proves permanent unsupported status; other failures stay unverifiable. */
export async function checkOmnidStdioBridge(
  conn: OmnidHostTransport,
  bridge: OmnidStdioBridge,
  timeoutMs = OMNID_STDIO_BRIDGE_CHECK_TIMEOUT_MS
): Promise<'running' | 'unverifiable'> {
  let channel: RemoteCommandChannel
  try {
    channel = await openOmnidStdioBridgeChannel(conn, bridge)
  } catch {
    return 'unverifiable'
  }
  const decoder = new OmnidStdioBridgeDecoder(bridge.mode)
  let stderr = ''
  let exitCode: number | null = null
  return new Promise((resolve, reject) => {
    let settled = false
    const timer = setTimeout(() => settle('unverifiable'), timeoutMs)
    function settle(verdict: 'running' | 'unverifiable' | Error): void {
      if (settled) {
        return
      }
      settled = true
      clearTimeout(timer)
      closeQuietly(channel)
      decoder.destroy()
      if (verdict instanceof Error) {
        reject(verdict)
      } else {
        resolve(verdict)
      }
    }
    const unavailable = (detail: string): Error =>
      new OmnidStdioBridgeUnavailableError(
        `The SSH host could not run the stdio bridge for this host’s Omni server: ${detail}`
      )
    decoder.on('signal', (signal: OmnidStdioBridgeSignal) => {
      settle(signal === 'no-node' ? unavailable('no pinned Node runtime') : 'running')
    })
    decoder.on('error', () => settle('unverifiable'))
    decoder.resume()
    channel.pipe(decoder)
    channel.stderr.on('data', (chunk: Buffer) => {
      stderr = (stderr + chunk.toString('utf8')).slice(-MAX_STDERR_TAIL_CHARS)
    })
    channel.on('exit', (code: unknown) => {
      exitCode = typeof code === 'number' ? code : null
    })
    channel.on('close', () => {
      // Only command-not-found is permanent; lost channels or interrupted script/runtime execution prove nothing.
      settle(
        COMMAND_NOT_FOUND_EXITS.has(exitCode)
          ? unavailable(`exit ${exitCode}${stderr.trim() ? `: ${stderr.trim()}` : ''}`)
          : 'unverifiable'
      )
    })
    channel.on('error', () => settle('unverifiable'))
  })
}
