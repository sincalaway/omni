/** Pair with an already-running foreign build before considering update; an unpaired first deploy cannot census its terminals. */
import type { ServeReadiness } from '../../server/serve-readiness'
import type { OmnidManagedDeferral } from '../../../shared/remote-runtime/omnid-lifecycle/omnid-managed-runtime'
import { omnidActivationFenceRefusal } from './omnid-activation-fence-hold'
import { OmnidActiveReadinessError, probeActiveOmnidReadiness } from './omnid-active-readiness'
import type { OmnidActivationRecord } from './omnid-activation-record'
import { readOmnidActivationRecord } from './omnid-activation-record-store'
import { wakeStoppedManagedOmnid } from '../lifecycle/omnid-managed-wake'
import { resolveOmnidSlotIdentity, type OmnidSlotOptions } from './omnid-recovery-slot'

export type OmnidRunningAdoption = {
  version: string
  readiness: ServeReadiness
  /** Reads the adopted slot's readiness again, e.g. after it rebinds its port. */
  reprobe: () => Promise<ServeReadiness>
}

/** No foreign activation returns null for normal deploy. A held peer fence defers: deploying without pairing would only fail census (#28833). */
export async function adoptRunningOmnidVersion(
  slot: OmnidSlotOptions,
  record: OmnidActivationRecord,
  localVersion: string,
  retryClearedFence = true
): Promise<OmnidRunningAdoption | OmnidManagedDeferral | null> {
  if (!record.active || record.active === localVersion) {
    return null
  }
  // Wake only on proven server exit; idle stops leave daemon terminals alive.
  const wake = await wakeStoppedManagedOmnid(slot)
  switch (wake.outcome) {
    // Another desktop stopped it meanwhile; the deploy's own gates decide.
    case 'not-activated':
      return null
    case 'fenced': {
      // E.g. another desktop starting it after a reboot; a later connect pairs with it.
      const { cleared, ...refusal } = await omnidActivationFenceRefusal(slot, 'server start')
      if (cleared && retryClearedFence) {
        return adoptRunningOmnidVersion(slot, record, localVersion, false)
      }
      return { outcome: 'deferred', candidateVersion: localVersion, ...refusal, forceable: false }
    }
    case 'unverifiable':
      throw new OmnidActiveReadinessError(
        'unverifiable',
        `Omni ${record.active} runs this host's server, but its process state is unverifiable, ` +
          'so it was left as it is. Try connecting again.'
      )
    case 'recovery-refused':
      throw new Error(wake.reason)
    case 'serving':
    case 'started':
      break
  }
  // Re-read activation because wake follows peer changes to the current record.
  const active = (await readOmnidActivationRecord(slot)).active
  if (!active || active === localVersion) {
    return null
  }
  const identity = await resolveOmnidSlotIdentity(slot, active)
  const reprobe = () =>
    probeActiveOmnidReadiness(
      { ...slot, remoteInstallDir: identity.remoteDir },
      { buildHash: identity.buildHash, fullVersion: identity.version }
    )
  return { version: active, readiness: await reprobe(), reprobe }
}
