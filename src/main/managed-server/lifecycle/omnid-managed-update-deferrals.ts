import type { OmnidManagedDeferral } from '../../../shared/remote-runtime/omnid-lifecycle/omnid-managed-runtime'
import type { OmnidActivationRecord } from '../activation/omnid-activation-record'

type RecordedDeferral = OmnidManagedDeferral & { deferredAt: string }

/** Which activation a host is on: a version alone repeats when a host moves away and back. */
export type OmnidIncumbent = Pick<OmnidActivationRecord, 'active' | 'activatedAt'>

type StoredDeferral = RecordedDeferral & {
  /** The host's activation when the deferral was recorded. */
  incumbentAtDeferral: OmnidIncumbent
}

const deferrals = new Map<string, StoredDeferral>()

export function recordManagedOmnidUpdateDeferral(
  environmentId: string,
  deferral: OmnidManagedDeferral,
  incumbent: OmnidIncumbent,
  now = new Date()
): void {
  deferrals.set(environmentId, {
    ...deferral,
    deferredAt: now.toISOString(),
    incumbentAtDeferral: { active: incumbent.active, activatedAt: incumbent.activatedAt }
  })
}

export function clearManagedOmnidUpdateDeferral(environmentId: string): void {
  deferrals.delete(environmentId)
}

/** Forget a deferral once the host's activation moves, since it described a host state that is gone
 *  (builds of one release differ only by an unorderable content hash, #38400), or once its candidate
 *  is the build the host runs, since nothing is left to update. */
export function currentManagedOmnidUpdateDeferral(
  environmentId: string,
  incumbent: OmnidIncumbent
): RecordedDeferral | null {
  const stored = deferrals.get(environmentId)
  if (!stored) {
    return null
  }
  const { incumbentAtDeferral, ...deferral } = stored
  if (
    incumbent.active === deferral.candidateVersion ||
    incumbentAtDeferral.active !== incumbent.active ||
    incumbentAtDeferral.activatedAt !== incumbent.activatedAt
  ) {
    clearManagedOmnidUpdateDeferral(environmentId)
    return null
  }
  return deferral
}
