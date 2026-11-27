/** Reject activation over state a newer host build may already have migrated. */
import { compareAppVersions } from '../../../shared/app-lifecycle/identity/app-version'
import type { OmnidActivationRecord } from './omnid-activation-record'

export type OmnidHostVersionRefusal = 'host-newer'

export function refuseOmnidHostDowngrade(
  record: OmnidActivationRecord,
  candidateVersion: string,
  appVersion: string
): OmnidHostVersionRefusal | null {
  // Restarting the stopped build cannot downgrade state.
  if (record.active === null && record.previous === candidateVersion) {
    return null
  }
  // Older Stop records omit app version; refuse only proven newer hosts or they would be stranded.
  if (!record.activeAppVersion) {
    return null
  }
  return compareAppVersions(record.activeAppVersion, appVersion) > 0 ? 'host-newer' : null
}
