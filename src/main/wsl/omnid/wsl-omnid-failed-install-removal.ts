/** A slot this connect uploaded whose candidate then failed its start check is deleted, so the next connect re-uploads it instead of relaunching the same broken bytes. */
import { readOmnidActivationRecord } from '../../managed-server/activation/omnid-activation-record-store'
import { omnidGcPinnedDirNames } from '../../managed-server/activation/omnid-activation-record'
import {
  probeOmnidSlotReadiness,
  provenLiveDaemonVersion
} from '../../managed-server/lifecycle/omnid-managed-version-gc'
import { withOmnidActivationLock } from '../../managed-server/activation/omnid-activation-lock'
import { removeRemoteInstallVersionDir } from '../../managed-server/install/remote-install-gc'
import {
  OMNID_INSTALL_MODEL,
  remoteInstallDirName
} from '../../managed-server/install/remote-install-model'
import { readOmnidGcTransactionPins } from '../../managed-server/activation/omnid-gc-transaction-pins'
import {
  omnidSlotDir,
  type OmnidSlotOptions
} from '../../managed-server/activation/omnid-recovery-slot'
import type { OmnidDeployResult } from '../../managed-server/install/omnid-remote-deploy'
import { isWslOmnidSlotInUse } from './wsl-omnid-slot-process-probe'

export async function removeFailedFreshWslOmnidInstall(
  slot: OmnidSlotOptions,
  deployed: OmnidDeployResult
): Promise<void> {
  if (
    deployed.outcome !== 'installed-not-activated' ||
    !deployed.startCheckFailed ||
    !deployed.freshlyInstalled
  ) {
    return
  }
  const version = deployed.fullVersion
  try {
    // Under the activation fence, so no activator can preflight or launch this slot meanwhile.
    const outcome = await withOmnidActivationLock(
      slot,
      async () => {
        if (!(await mayRemove(slot, version))) {
          return 'pinned'
        }
        const removed = await removeRemoteInstallVersionDir(
          slot.conn,
          OMNID_INSTALL_MODEL,
          omnidSlotDir(slot, version),
          slot.host,
          { isDirLive: (dir) => isWslOmnidSlotInUse(slot, dir) }
        )
        return removed ? 'removed' : 'in-use'
      },
      () => 'fenced'
    )
    console.warn(
      outcome === 'removed'
        ? `[wsl-omnid] Removed omnid ${version}, which failed its start check after install.`
        : `[wsl-omnid] Kept failed omnid ${version} (${outcome}): it may still be in use.`
    )
  } catch (error) {
    // The connect already failed; a cleanup error must not replace its reason.
    console.warn(`[wsl-omnid] Could not remove failed omnid ${version}:`, error)
  }
}

/** The GC's pins: active, rollback target, the active daemon's build and any journaled slot. */
async function mayRemove(slot: OmnidSlotOptions, version: string): Promise<boolean> {
  const dirName = remoteInstallDirName(OMNID_INSTALL_MODEL, version)
  const record = await readOmnidActivationRecord(slot)
  // Nothing active serves terminals; a daemon the rejected candidate left here is caught by the process probe.
  const liveDaemonVersion = record.active
    ? provenLiveDaemonVersion(await probeOmnidSlotReadiness(slot, record.active))
    : null
  if (liveDaemonVersion === undefined) {
    return false
  }
  if (omnidGcPinnedDirNames(record, liveDaemonVersion).includes(dirName)) {
    return false
  }
  const transaction = await readOmnidGcTransactionPins(slot, { callerHoldsFence: true })
  return transaction.state === 'pinned' && !transaction.dirNames.includes(dirName)
}
