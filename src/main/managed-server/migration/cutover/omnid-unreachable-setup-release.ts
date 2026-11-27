/** Release conversion setups stranded before staging by refused SSH forwarding. Stop any activated slot, unregister, then use undeployed-fence release; source rows remain intact for retry. */
import { listEnvironments } from '../../../../shared/remote-runtime/host-store/runtime-environment-store'
import { removeManagedOmnidEnvironment } from '../../../../shared/remote-runtime/host-store/runtime-environment-managed-omnid-store'
import { findOmnidMigrationSourceCutoverForTarget } from '../../../persistence/migrating-omnid-catalog/cutover-journals/omnid-migration-cutover-journal'
import { releaseUndeployedMigrationFence } from '../../../ssh/migration-source/omnid-migration-source-fence'
import { closeOmnidManagedTunnel } from '../../lifecycle/omnid-managed-tunnel'
import type { SshTargetOmnidClaims } from '../../../ssh/targets/ssh-target-omnid-claims'
import { withOmnidActivationLock } from '../../activation/omnid-activation-lock'
import { withDeactivatedVersionCommitted } from '../../activation/omnid-activation-record'
import {
  readOmnidActivationRecord,
  writeOmnidActivationRecord
} from '../../activation/omnid-activation-record-store'
import { managedOmnidSlot } from '../../lifecycle/omnid-managed-runtime-context'
import { resolveOmnidRemoteContext } from '../../install/omnid-remote-context'
import { omnidStopFreedTheHost } from '../../install/omnid-remote-process-control'
import { omnidSlotDir, stopOmnidSlot } from '../../activation/omnid-recovery-slot'

import {
  getSshConnectionManager,
  getSshTargetRegistryStore
} from '../../../ssh/targets/ssh-target-registry'
import { errorMessage } from '../../../../shared/errors/error-message'

export async function releaseUnreachableOmnidSetup(args: {
  userDataPath: string
  claims: SshTargetOmnidClaims
  targetId: string
  signal?: AbortSignal
}): Promise<void> {
  const cutover = findOmnidMigrationSourceCutoverForTarget(args.userDataPath, args.targetId)
  // Staged/committed destinations require their own evidence before release.
  if (cutover?.phase !== 'source-fenced') {
    return
  }
  const environmentId = cutover.destinationEnvironmentId
  await closeOmnidManagedTunnel(environmentId).catch(() => undefined)
  await stopStrandedOmnid(args.targetId, args.signal).catch((error: unknown) => {
    console.warn(`[omnid] Could not stop the unreachable setup's server: ${errorMessage(error)}`)
  })
  const isRegistered = async (id: string): Promise<boolean> =>
    (await listEnvironments(args.userDataPath)).some((entry) => entry.id === id)
  // Unregister first so an interrupted release leaves a recoverable undeployed fence.
  if (await isRegistered(environmentId)) {
    await removeManagedOmnidEnvironment(args.userDataPath, environmentId)
  }
  await releaseUndeployedMigrationFence({
    userDataPath: args.userDataPath,
    claims: args.claims,
    targetId: args.targetId,
    isDestinationRegistered: isRegistered,
    signal: args.signal
  })
}

/** Clear active only after proven slot exit; daemon terminals may outlive it. */
async function stopStrandedOmnid(targetId: string, signal?: AbortSignal): Promise<void> {
  const target = getSshTargetRegistryStore()?.getTarget(targetId)
  const connectionManager = getSshConnectionManager()
  if (!target || !connectionManager) {
    return
  }
  const context = await resolveOmnidRemoteContext(
    target,
    await connectionManager.connect(target),
    signal
  )
  if (!context.activationRecord.active) {
    return
  }
  // Port is irrelevant because this recovery never launches a slot.
  const slot = managedOmnidSlot(context, 0, signal)
  await withOmnidActivationLock(
    slot,
    async () => {
      const record = await readOmnidActivationRecord(slot)
      if (!record.active) {
        return
      }
      const stopped = await stopOmnidSlot(slot, omnidSlotDir(slot, record.active), false)
      if (omnidStopFreedTheHost(stopped)) {
        await writeOmnidActivationRecord(slot, withDeactivatedVersionCommitted(record))
      }
    },
    () => undefined
  )
}
