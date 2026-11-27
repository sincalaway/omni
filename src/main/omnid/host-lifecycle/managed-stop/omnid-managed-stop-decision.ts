// Exclusive hard links arbitrate stop versus cancel; cancel cannot succeed once dispatch wins.
import { linkSync, rmSync } from 'node:fs'
import { randomUUID } from 'node:crypto'
import { writeDurableSecureJsonFile } from '../../../../shared/secure-storage/secure-file'
import {
  OmnidManagedStopDecisionSchema,
  OmnidManagedStopRequestSchema,
  type OmnidManagedStopDecision,
  type OmnidManagedStopRequest
} from '../../../../shared/remote-runtime/omnid-lifecycle/omnid-stop-request'
import { omnidStopReceiptPath, readOmnidStopReceipt } from './omnid-completed-stop-receipt'
import { hasErrorCode } from '../../../daemon/endpoint/identity/daemon-process-inspection'

type OmnidManagedStopDecisionValue = OmnidManagedStopDecision['decision']

export function readOmnidManagedStopDecision(
  request: OmnidManagedStopRequest
): OmnidManagedStopDecisionValue | null {
  return readOmnidStopReceipt(request, 'decision', OmnidManagedStopDecisionSchema)?.decision ?? null
}

export function claimOmnidManagedStopDecision(
  input: OmnidManagedStopRequest,
  decision: OmnidManagedStopDecisionValue
): OmnidManagedStopDecisionValue {
  const request = OmnidManagedStopRequestSchema.parse(input)
  const path = omnidStopReceiptPath(request, 'decision')
  const staged = `${path}.${process.pid}.${randomUUID()}.staged`
  const record: OmnidManagedStopDecision = {
    schemaVersion: 1,
    kind: 'omnid_managed_stop_decision',
    request,
    decision
  }
  if (!writeDurableSecureJsonFile(staged, record)) {
    rmSync(staged, { force: true })
    throw new Error('omnid_managed_stop_decision_permissions_unconfirmed')
  }
  try {
    linkSync(staged, path)
    return decision
  } catch (error) {
    if (!hasErrorCode(error, 'EEXIST')) {
      throw error
    }
    const standing = readOmnidManagedStopDecision(request)
    if (!standing) {
      throw new Error('omnid_managed_stop_decision_unverifiable')
    }
    return standing
  } finally {
    rmSync(staged, { force: true })
  }
}
