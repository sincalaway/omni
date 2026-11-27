/**
 * A same-version WSL connect takes one activation fence instead of two: the deploy confirms the
 * slot is installed and skips its own fence, then the wake's fence re-reads the record and starts
 * the slot if it stopped. A fence the snapshot saw held, another version active by then, or a busy
 * fence all run the full deploy and wake, as before.
 */
import type { OmnidActivationRecord } from '../../managed-server/activation/omnid-activation-record'
import { wakeExpectedOmnidUnderOneFence } from '../../managed-server/lifecycle/omnid-managed-wake'
import type {
  OmnidDeployOptions,
  OmnidDeployResult
} from '../../managed-server/install/omnid-remote-deploy'
import type { OmnidSlotOptions } from '../../managed-server/activation/omnid-recovery-slot'

type DeployExtra = Pick<OmnidDeployOptions, 'preRead' | 'sameVersionFencedByCaller'>

export async function deployWslOmnidWithOneFence(
  slot: OmnidSlotOptions,
  deploy: (extra: DeployExtra) => Promise<OmnidDeployResult>,
  hinted: { preRead?: { record: OmnidActivationRecord; fenceOpen: boolean } }
): Promise<{ deployed: OmnidDeployResult; woken: boolean }> {
  if (!hinted.preRead?.fenceOpen) {
    return { deployed: await deploy(hinted), woken: false }
  }
  const first = await deploy({ ...hinted, sameVersionFencedByCaller: true })
  if (first.outcome !== 'already-active') {
    return { deployed: first, woken: false }
  }
  const wake = await wakeExpectedOmnidUnderOneFence(slot, first.fullVersion)
  if (wake.outcome === 'replan' || wake.outcome === 'fenced') {
    // The host moved since the snapshot, so this deploy takes no hints.
    return { deployed: await deploy({}), woken: false }
  }
  if (wake.outcome === 'recovery-refused') {
    throw new Error(wake.reason)
  }
  return { deployed: first, woken: true }
}
