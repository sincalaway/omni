// Readiness and instance-lock records must agree before the slot's own build requests a stop.
import { randomUUID } from 'node:crypto'
import { quotePosixShell } from '../../../shared/shell/launch/shell-argument-quoting'
import { selectOmnidSlotRuntimeCommand } from '../install/omnid-remote-runtime'
import {
  parseOmnidReadinessWaitOutput,
  readOmnidReadinessNowCommand
} from '../install/omnid-remote-readiness-wait'
import { execOmnidRemote } from '../install/omnid-remote-runtime-control'
import { readBoundedOmnidRemoteRecord } from '../install/omnid-remote-record-file'
import { omnidSlotDir, type OmnidSlotOptions } from '../activation/omnid-recovery-slot'
import { isWindowsRemoteHost, joinRemotePath } from '../../ssh/remote-host/ssh-remote-platform'
import { isUnconfirmedSshCommandTermination } from '../../ssh/remote-exec/remote-exec-command'
import {
  omnidWindowsNodeCommandLine,
  omnidWindowsSlotOpCommand,
  readOmnidWindowsEncodedAnswer
} from '../install/omnid-remote-windows-node'
import { OMNID_WINDOWS_RUNTIME_MARKER } from '../host-state/omnid-windows-host-script'
import { OMNID_LOCK_FILE_NAME } from '../../omnid/instance-lock/omnid-instance-lock'
import { parseOmnidInstanceLockRecord } from '../../omnid/instance-lock/omnid-instance-lock-record'
import {
  OMNID_CANCEL_MANAGED_STOP_FLAG,
  OMNID_COMPLETE_MANAGED_STOP_FLAG,
  OMNID_MANAGED_STOP_REQUEST_FILE_FLAG,
  OMNID_STOP_REQUESTS_CAPABILITY,
  OmnidManagedStopCancellationSchema,
  OmnidManagedStopCompletionSchema,
  type OmnidManagedStopCancellation,
  type OmnidManagedStopCompletion,
  type OmnidManagedStopContext,
  type OmnidManagedStopRequest
} from '../../../shared/remote-runtime/omnid-lifecycle/omnid-stop-request'

const LOCK_RECORD_MAX_BYTES = 64 * 1024

export type OmnidManagedStopTarget =
  | { state: 'ready'; context: OmnidManagedStopContext }
  | { state: 'refused'; verdict: 'unverifiable'; code: string; reason: string }

function refused(code: string, reason: string): OmnidManagedStopTarget {
  return { state: 'refused', verdict: 'unverifiable', code, reason }
}

export async function readRemoteOmnidManagedStopTarget(
  options: OmnidSlotOptions,
  version: string
): Promise<OmnidManagedStopTarget> {
  const slotDir = omnidSlotDir(options, version)
  const readiness = parseOmnidReadinessWaitOutput(
    options.host,
    await execOmnidRemote(options, readOmnidReadinessNowCommand(options.host, slotDir))
  )
  if (readiness.state !== 'ready' || !readiness.readiness.health) {
    return refused(
      'omnid_managed_stop_readiness_unverifiable',
      `omnid ${version} has no readable readiness record, so the running instance is unknown.`
    )
  }
  const { health, runtimeId } = readiness.readiness
  if (health.stopRequests !== OMNID_STOP_REQUESTS_CAPABILITY) {
    return refused(
      'omnid_managed_stop_unsupported',
      `omnid ${version} predates managed stop requests; it can only be stopped by signal.`
    )
  }
  const lockPath = joinRemotePath(options.host, options.userDataDir, OMNID_LOCK_FILE_NAME)
  const lockRead = await readBoundedOmnidRemoteRecord(options, lockPath, LOCK_RECORD_MAX_BYTES)
  const lock = lockRead.state === 'present' ? parseOmnidInstanceLockRecord(lockRead.raw) : null
  if (!lock || lock.pid !== health.pid || !runtimeId) {
    return refused(
      'omnid_managed_stop_instance_unverifiable',
      `The instance lock does not name the omnid ${version} that published readiness.`
    )
  }
  return {
    state: 'ready',
    context: {
      version,
      runtimeId,
      instance: {
        pid: lock.pid,
        startedAtMs: lock.startedAtMs,
        // Newer slots use boot/start ticks to avoid wall-clock drift; older readers drop them.
        ...(lock.linuxStartTicks && lock.bootId
          ? { linuxStartTicks: lock.linuxStartTicks, bootId: lock.bootId }
          : {}),
        nonce: lock.nonce,
        lockPath
      }
    }
  }
}

export async function completeRemoteOmnidManagedStop(
  options: OmnidSlotOptions,
  request: OmnidManagedStopRequest
): Promise<OmnidManagedStopCompletion> {
  return OmnidManagedStopCompletionSchema.parse(
    await runSlotCommand(options, request, OMNID_COMPLETE_MANAGED_STOP_FLAG)
  )
}

export async function cancelRemoteOmnidManagedStop(
  options: OmnidSlotOptions,
  request: OmnidManagedStopRequest
): Promise<OmnidManagedStopCancellation> {
  return OmnidManagedStopCancellationSchema.parse(
    await runSlotCommand(options, request, OMNID_CANCEL_MANAGED_STOP_FLAG)
  )
}

// The slot's own build owns its stop-request format.
async function runSlotCommand(
  options: OmnidSlotOptions,
  request: OmnidManagedStopRequest,
  flag: string
): Promise<unknown> {
  const slotDir = omnidSlotDir(options, request.version)
  const entry = joinRemotePath(options.host, slotDir, 'omnid.js')
  const output = isWindowsRemoteHost(options.host)
    ? await runWindowsSlotCommand(options, slotDir, entry, request, flag)
    : await execOmnidRemote(
        options,
        `${selectOmnidSlotRuntimeCommand(options.host, slotDir, options.nodePath)} && ` +
          `"$omnid_runtime" ${quotePosixShell(entry)} ${flag} ${quotePosixShell(JSON.stringify(request))}`
      )
  const line = output
    .trim()
    .split('\n')
    .findLast((candidate) => candidate.trim().startsWith('{'))
  if (!line) {
    throw new Error('omnid managed stop command returned no verifiable answer')
  }
  const parsed: unknown = JSON.parse(line)
  if (typeof parsed !== 'object' || parsed === null) {
    throw new Error('omnid managed stop command returned no verifiable answer')
  }
  if (!('transactionId' in parsed) || parsed.transactionId !== request.transactionId) {
    throw new Error('omnid managed stop command answered another transaction')
  }
  return parsed
}

// Stage JSON on Windows to avoid two command-line quoting layers.
async function runWindowsSlotCommand(
  options: OmnidSlotOptions,
  slotDir: string,
  entry: string,
  request: OmnidManagedStopRequest,
  flag: string
): Promise<string> {
  const runtime = readOmnidWindowsEncodedAnswer(
    await execOmnidRemote(
      options,
      omnidWindowsSlotOpCommand(options.host, slotDir, 'slot-runtime', [slotDir])
    ),
    OMNID_WINDOWS_RUNTIME_MARKER
  )
  if (!runtime) {
    throw new Error('The Windows host did not name the runtime this omnid slot needs.')
  }
  const staged = joinRemotePath(options.host, slotDir, `.omnid-stop-command-${randomUUID()}.json`)
  let removeStaged = true
  try {
    await options.conn.writeFile(staged, JSON.stringify(request), {
      hostPlatform: options.host,
      signal: options.signal
    })
    return await execOmnidRemote(
      options,
      omnidWindowsNodeCommandLine(runtime, [
        entry,
        flag,
        OMNID_MANAGED_STOP_REQUEST_FILE_FLAG,
        staged
      ])
    )
  } catch (error) {
    // Unconfirmed commands may still be reading the staged request.
    removeStaged = !isUnconfirmedSshCommandTermination(error)
    throw error
  } finally {
    if (removeStaged) {
      await execOmnidRemote(
        options,
        omnidWindowsSlotOpCommand(options.host, slotDir, 'remove-file', [staged])
      ).catch(() => {})
    }
  }
}
