import { rmSync } from 'node:fs'
import type {
  OmnidManagedStopCancellation,
  OmnidManagedStopRequest
} from '../../../../shared/remote-runtime/omnid-lifecycle/omnid-stop-request'
import { claimOmnidManagedStopDecision } from './omnid-managed-stop-decision'
import {
  omnidManagedStopRequestPath,
  readOmnidManagedStopRequest
} from './omnid-managed-stop-request'

/** Dispatched stops cannot be canceled; their completion verdict remains authoritative. */
export function cancelOmnidManagedStop(
  request: OmnidManagedStopRequest
): OmnidManagedStopCancellation['outcome'] {
  const outcome = claimOmnidManagedStopDecision(request, 'canceled')
  if (outcome === 'canceled') {
    withdrawOmnidManagedStopRequest(request)
  }
  return outcome
}

export function withdrawOmnidManagedStopRequest(request: OmnidManagedStopRequest): void {
  const path = omnidManagedStopRequestPath(request.instance)
  try {
    if (readOmnidManagedStopRequest(path).transactionId === request.transactionId) {
      rmSync(path, { force: true })
    }
  } catch {
    // The persisted decision fences this transaction even if its request is gone.
  }
}
