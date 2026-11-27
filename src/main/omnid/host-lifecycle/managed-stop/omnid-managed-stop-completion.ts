// Request shutdown without signaling; only kernel identity, owner change or PID absence proves exit.
import { setTimeout as delay } from 'node:timers/promises'
import { writeDurableSecureJsonFile } from '../../../../shared/secure-storage/secure-file'
import {
  OmnidManagedStopRequestSchema,
  omnidManagedStopRequestKey,
  type OmnidManagedStopInstance,
  type OmnidManagedStopRequest,
  type OmnidManagedStopVerdict
} from '../../../../shared/remote-runtime/omnid-lifecycle/omnid-stop-request'
import {
  compareOmnidProcessIdentity,
  recordedOmnidProcessIncarnation,
  type OmnidProcessIdentityReaders,
  type OmnidRecordedIdentity
} from '../../instance-lock/omnid-process-start-time'
import { getPsProcessIdentityAsync } from '../../../daemon/endpoint/identity/daemon-process-identity-query'
import {
  hasErrorCode,
  inspectProcessSignal
} from '../../../daemon/endpoint/identity/daemon-process-inspection'
import { persistOmnidCompletedStopReceipt } from './omnid-completed-stop-receipt'
import { readOmnidManagedStopDecision } from './omnid-managed-stop-decision'
import { withdrawOmnidManagedStopRequest } from './omnid-managed-stop-cancellation'
import {
  omnidInstanceLockNames,
  omnidManagedStopRequestPath,
  readOmnidInstanceLockNaming,
  readOmnidManagedStopRequest
} from './omnid-managed-stop-request'
import {
  OMNID_STOP_COMPLETION_POLL_ATTEMPTS,
  OMNID_STOP_COMPLETION_POLL_MS
} from './omnid-stop-deadlines'

type OmnidProcessProbe = (pid: number) => 'alive' | 'missing' | 'unverifiable'

export type OmnidManagedStopCompletionOptions = OmnidProcessIdentityReaders & {
  probeProcess?: OmnidProcessProbe
  sleep?: () => Promise<void>
  attempts?: number
  now?: () => Date
}

function defaultProbe(pid: number): ReturnType<OmnidProcessProbe> {
  const signal = inspectProcessSignal(pid)
  // EPERM proves some process holds the PID; it cannot prove ours exited.
  return signal === 'occupied' ? 'alive' : signal === 'missing' ? 'missing' : 'unverifiable'
}

async function observeInstance(
  instance: OmnidManagedStopInstance,
  recorded: OmnidRecordedIdentity,
  options: OmnidManagedStopCompletionOptions
): Promise<OmnidManagedStopVerdict> {
  const probe = (options.probeProcess ?? defaultProbe)(instance.pid)
  if (probe !== 'alive') {
    return probe === 'missing' ? 'exited' : 'unverifiable'
  }
  // macOS reads start time by forking setuid ps: run it async so polls never block this loop.
  // Linux procfs, Windows kernel reads and recorded incarnations stay with the sync readers.
  const startedAtMs =
    process.platform !== 'darwin' ||
    options.startedAtMs ||
    recordedOmnidProcessIncarnation(recorded)
      ? undefined
      : ((await getPsProcessIdentityAsync(instance.pid))?.startedAtMs ?? null)
  // Wall-clock drift alone cannot prove PID reuse.
  const identity = compareOmnidProcessIdentity(
    instance.pid,
    recorded,
    startedAtMs === undefined ? options : { ...options, startedAtMs: () => startedAtMs }
  )
  return identity === 'differs' ? 'exited' : identity === 'unproven' ? 'unverifiable' : 'live'
}

/** Recover incarnation data from the lock for older clients that omit it. */
function recordedIdentity(instance: OmnidManagedStopInstance): OmnidRecordedIdentity {
  if (recordedOmnidProcessIncarnation(instance)) {
    return instance
  }
  let record: OmnidRecordedIdentity | null = null
  try {
    record = readOmnidInstanceLockNaming(instance)
  } catch {
    return instance
  }
  if (!record) {
    return instance
  }
  return { ...instance, ...recordedOmnidProcessIncarnation(record), identity: record.identity }
}

export async function completeOmnidManagedStop(
  input: OmnidManagedStopRequest,
  options: OmnidManagedStopCompletionOptions = {}
): Promise<OmnidManagedStopVerdict> {
  const request = OmnidManagedStopRequestSchema.parse(input)
  const attempts = options.attempts ?? OMNID_STOP_COMPLETION_POLL_ATTEMPTS
  if (!Number.isSafeInteger(attempts) || attempts < 1 || attempts > 240) {
    throw new Error('omnid_managed_stop_invalid_attempts')
  }
  const completed = (): 'exited' => {
    persistOmnidCompletedStopReceipt(request, (options.now ?? (() => new Date()))())
    return 'exited'
  }
  const recorded = recordedIdentity(request.instance)
  let verdict = await observeInstance(request.instance, recorded, options)
  if (verdict !== 'live') {
    return verdict === 'exited' ? completed() : verdict
  }
  if (!lockStillNamesInstance(request.instance)) {
    // A live process that relinquished its lock is no longer ours to address.
    return 'unverifiable'
  }
  if (readOmnidManagedStopDecision(request) === 'canceled') {
    return 'live'
  }
  const requestPath = omnidManagedStopRequestPath(request.instance)
  if (!existingRequestMatches(requestPath, request)) {
    return 'unverifiable'
  }
  if (!writeDurableSecureJsonFile(requestPath, request)) {
    throw new Error('omnid_managed_stop_request_permissions_unconfirmed')
  }
  // A cancel between the first check and write had no request file to remove.
  if (readOmnidManagedStopDecision(request) === 'canceled') {
    withdrawOmnidManagedStopRequest(request)
    return 'live'
  }
  for (let attempt = 0; attempt < attempts; attempt++) {
    await (options.sleep ?? (() => delay(OMNID_STOP_COMPLETION_POLL_MS)))()
    verdict = await observeInstance(request.instance, recorded, options)
    if (verdict !== 'live') {
      return verdict === 'exited' ? completed() : verdict
    }
  }
  return 'live'
}

function lockStillNamesInstance(instance: OmnidManagedStopInstance): boolean {
  try {
    return omnidInstanceLockNames(instance)
  } catch {
    return false
  }
}

function existingRequestMatches(path: string, request: OmnidManagedStopRequest): boolean {
  try {
    return (
      omnidManagedStopRequestKey(readOmnidManagedStopRequest(path)) ===
      omnidManagedStopRequestKey(request)
    )
  } catch (error) {
    return hasErrorCode(error, 'ENOENT')
  }
}
