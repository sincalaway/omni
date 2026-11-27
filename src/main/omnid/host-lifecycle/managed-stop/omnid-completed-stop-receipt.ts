import { lstatSync } from 'node:fs'
import { dirname, join } from 'node:path'
import type { z } from 'zod'
import { readNodeFileSyncWithinLimit } from '../../../../shared/file-content/node-bounded-file-reader'
import { writeDurableSecureJsonFile } from '../../../../shared/secure-storage/secure-file'
import { hasErrorCode } from '../../../daemon/endpoint/identity/daemon-process-inspection'
import {
  OMNID_STOP_RECEIPTS_DIRNAME,
  OmnidCompletedStopReceiptSchema,
  OmnidManagedStopRequestSchema,
  OmnidDaemonRetirementRecordSchema,
  omnidManagedStopRequestKey,
  type OmnidCompletedStopReceipt,
  type OmnidDaemonRetirementRecord,
  type OmnidManagedStopRequest
} from '../../../../shared/remote-runtime/omnid-lifecycle/omnid-stop-request'

const RECEIPT_MAX_BYTES = 64 * 1024

type ReceiptKind = 'completed' | 'retirement' | 'decision'

export function omnidStopReceiptPath(request: OmnidManagedStopRequest, kind: ReceiptKind): string {
  const { transactionId, instance } = OmnidManagedStopRequestSchema.parse(request)
  const suffix = kind === 'completed' ? '' : `.${kind}`
  return join(
    dirname(instance.lockPath),
    OMNID_STOP_RECEIPTS_DIRNAME,
    `${transactionId}${suffix}.json`
  )
}

/** Absent returns null; mismatched request receipts throw. */
export function readOmnidStopReceipt<T extends { request: OmnidManagedStopRequest }>(
  request: OmnidManagedStopRequest,
  kind: ReceiptKind,
  schema: z.ZodType<T>
): T | null {
  const path = omnidStopReceiptPath(request, kind)
  try {
    if (!lstatSync(path).isFile()) {
      throw new Error('omnid_stop_receipt_unverifiable')
    }
  } catch (error) {
    if (hasErrorCode(error, 'ENOENT')) {
      return null
    }
    throw error
  }
  const receipt = schema.parse(
    JSON.parse(readNodeFileSyncWithinLimit(path, RECEIPT_MAX_BYTES).buffer.toString('utf8'))
  )
  if (omnidManagedStopRequestKey(receipt.request) !== omnidManagedStopRequestKey(request)) {
    throw new Error('omnid_stop_receipt_mismatch')
  }
  return receipt
}

function writeReceipt(request: OmnidManagedStopRequest, kind: ReceiptKind, receipt: unknown): void {
  if (!writeDurableSecureJsonFile(omnidStopReceiptPath(request, kind), receipt)) {
    throw new Error('omnid_stop_receipt_permissions_unconfirmed')
  }
}

export function readOmnidCompletedStopReceipt(
  request: OmnidManagedStopRequest
): OmnidCompletedStopReceipt | null {
  return readOmnidStopReceipt(request, 'completed', OmnidCompletedStopReceiptSchema)
}

/** Persist only after proven exit and fsync even existing receipts.
 * Missing retirement records remain unverifiable. */
export function persistOmnidCompletedStopReceipt(
  request: OmnidManagedStopRequest,
  exitedAt: Date
): OmnidCompletedStopReceipt {
  const parsed = OmnidManagedStopRequestSchema.parse(request)
  const retirement = parsed.retireIdleDaemon
    ? (readOmnidDaemonRetirementRecord(parsed)?.retirement ?? 'unverifiable')
    : undefined
  const receipt = readOmnidCompletedStopReceipt(parsed) ?? {
    schemaVersion: 1 as const,
    kind: 'omnid_managed_stop_completed' as const,
    request: parsed,
    exitedAt: exitedAt.toISOString(),
    ...(retirement ? { retirement } : {})
  }
  writeReceipt(parsed, 'completed', receipt)
  return receipt
}

export function readOmnidDaemonRetirementRecord(
  request: OmnidManagedStopRequest
): OmnidDaemonRetirementRecord | null {
  return readOmnidStopReceipt(request, 'retirement', OmnidDaemonRetirementRecordSchema)
}

export function persistOmnidDaemonRetirementRecord(
  request: OmnidManagedStopRequest,
  outcome: Pick<OmnidDaemonRetirementRecord, 'retirement' | 'liveSessions' | 'reason'>
): void {
  writeReceipt(request, 'retirement', {
    schemaVersion: 1,
    kind: 'omnid_managed_stop_retirement',
    request: OmnidManagedStopRequestSchema.parse(request),
    // Name fields explicitly; extra in-process fields would fail the strict schema.
    retirement: outcome.retirement,
    liveSessions: outcome.liveSessions,
    reason: outcome.reason
  })
}
