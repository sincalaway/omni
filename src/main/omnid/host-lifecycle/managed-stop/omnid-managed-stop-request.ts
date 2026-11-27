import { createHash } from 'node:crypto'
import { lstatSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { readNodeFileSyncWithinLimit } from '../../../../shared/file-content/node-bounded-file-reader'
import {
  OMNID_MANAGED_STOP_REQUEST_MAX_BYTES,
  OMNID_MANAGED_STOP_REQUEST_PREFIX,
  OmnidManagedStopRequestSchema,
  type OmnidManagedStopContext,
  type OmnidManagedStopInstance,
  type OmnidManagedStopRequest
} from '../../../../shared/remote-runtime/omnid-lifecycle/omnid-stop-request'
import {
  readOmnidInstanceLockRecord,
  type OmnidLockRecord
} from '../../instance-lock/omnid-instance-lock-record'

/** Nonce-scoped paths prevent requests from addressing a previous instance. */
export function omnidManagedStopRequestPath(instance: OmnidManagedStopInstance): string {
  const digest = createHash('sha256').update(instance.nonce).digest('hex')
  return join(dirname(instance.lockPath), `${OMNID_MANAGED_STOP_REQUEST_PREFIX}.${digest}`)
}

export function readOmnidManagedStopRequest(path: string): OmnidManagedStopRequest {
  if (!lstatSync(path).isFile()) {
    throw new Error('omnid_managed_stop_request_not_regular_file')
  }
  const { buffer } = readNodeFileSyncWithinLimit(path, OMNID_MANAGED_STOP_REQUEST_MAX_BYTES)
  return OmnidManagedStopRequestSchema.parse(JSON.parse(buffer.toString('utf8')))
}

function sameOmnidManagedStopInstance(
  left: OmnidManagedStopInstance,
  right: Pick<OmnidManagedStopInstance, 'pid' | 'startedAtMs' | 'nonce'>
): boolean {
  return (
    left.pid === right.pid && left.startedAtMs === right.startedAtMs && left.nonce === right.nonce
  )
}

export function omnidInstanceLockNames(instance: OmnidManagedStopInstance): boolean {
  return readOmnidInstanceLockNaming(instance) !== null
}

export function readOmnidInstanceLockNaming(
  instance: OmnidManagedStopInstance
): OmnidLockRecord | null {
  if (!lstatSync(instance.lockPath).isFile()) {
    return null
  }
  const record = readOmnidInstanceLockRecord(instance.lockPath)
  return record !== null && sameOmnidManagedStopInstance(instance, record) ? record : null
}

export function validateOmnidManagedStopRequest(
  context: OmnidManagedStopContext,
  requestPath: string
): OmnidManagedStopRequest {
  const request = readOmnidManagedStopRequest(requestPath)
  if (
    request.version !== context.version ||
    request.runtimeId !== context.runtimeId ||
    // Windows clients and servers may use different separators for the same lock.
    resolve(request.instance.lockPath) !== resolve(context.instance.lockPath) ||
    !sameOmnidManagedStopInstance(request.instance, context.instance)
  ) {
    throw new Error('omnid_managed_stop_request_identity_mismatch')
  }
  if (!omnidInstanceLockNames(context.instance)) {
    throw new Error('omnid_managed_stop_instance_lock_changed')
  }
  return request
}
