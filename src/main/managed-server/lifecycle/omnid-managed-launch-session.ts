import type { OmnidManagedRestartResult } from '../../../shared/remote-runtime/omnid-lifecycle/omnid-managed-runtime'
import {
  omnidLaunchSshSessionProbeCommand,
  parseOmnidLaunchSshSession,
  recordsOmnidLaunchSshSession,
  type OmnidLaunchSshSession
} from '../install/omnid-launch-ssh-session'
import { withManagedOmnidLifecycle } from './omnid-managed-lifecycle'
import {
  managedOmnidInstallDir,
  managedOmnidSlot,
  requireManagedOmnidEnvironment,
  requireManagedOmnidInfrastructure,
  resolveLinkedOmnidContext
} from './omnid-managed-runtime-context'
import { resolveOmnidRemoteContext } from '../install/omnid-remote-context'

import { rebuildOmnidManagedTunnel } from './omnid-managed-tunnel'
import { wakeStoppedManagedOmnid } from './omnid-managed-wake'
import { omnidSlotDir } from '../activation/omnid-recovery-slot'
import { execOmnidRemote } from '../install/omnid-remote-runtime-control'
import { collectManagedTerminalCensus } from './omnid-terminal-census-client'
import { updateTerminalCounts } from '../activation/omnid-fenced-stop'
import { stopIdleOmnidForRestart } from './omnid-idle-restart-stop'

export async function readManagedOmnidLaunchSshSession(
  userDataPath: string,
  environmentId: string
): Promise<OmnidLaunchSshSession> {
  const { deployment } = await requireManagedOmnidEnvironment(userDataPath, environmentId)
  const { connectionManager, targetStore } = requireManagedOmnidInfrastructure()
  const target = targetStore.getTarget(deployment.sshTargetId)
  // Background checks must not reconnect hosts the user left.
  const connection =
    target && connectionManager.getState(target.id)?.status === 'connected'
      ? (connectionManager.getConnection(target.id) ?? null)
      : null
  if (!target || !connection) {
    return 'unverifiable'
  }
  const context = await resolveOmnidRemoteContext(target, connection)
  if (!recordsOmnidLaunchSshSession(context.host)) {
    return 'not-applicable'
  }
  const active = context.activationRecord.active
  if (!active) {
    return 'not-recorded'
  }
  return parseOmnidLaunchSshSession(
    await execOmnidRemote(
      { conn: context.connection, host: context.host },
      omnidLaunchSshSessionProbeCommand(
        context.host,
        managedOmnidInstallDir(context, active),
        context.userDataDir
      )
    )
  )
}

/** Restart only without terminals: surviving daemons retain the old SSH-session attribution. */
export async function restartManagedOmnidEnvironment(
  userDataPath: string,
  selector: string
): Promise<OmnidManagedRestartResult> {
  return await withManagedOmnidLifecycle(
    userDataPath,
    selector,
    async ({ environment, deployment }) => {
      const context = await resolveLinkedOmnidContext(environment, deployment)
      if (!context.activationRecord.active) {
        return { outcome: 'not-restarted', reason: 'This host has no activated Omni server.' }
      }
      const counts = updateTerminalCounts((options) =>
        collectManagedTerminalCensus(
          userDataPath,
          environment,
          context.activationRecord,
          undefined,
          options
        )
      )
      // Reject live terminals before waiting for the host lock.
      const census = await counts.countFirst()
      if (census.liveSessions !== 0) {
        return { outcome: 'terminals-running', liveSessions: census.liveSessions }
      }
      const slot = managedOmnidSlot(context, deployment.remotePort)
      const stopped = await stopIdleOmnidForRestart(slot, counts)
      if (stopped.state === 'terminals-running') {
        return { outcome: 'terminals-running', liveSessions: stopped.liveSessions }
      }
      if (stopped.state === 'kept') {
        return { outcome: 'not-restarted', reason: stopped.reason }
      }
      // Wake even when daemon retirement failed: the stopped server cannot serve clients.
      const wake = await wakeStoppedManagedOmnid(slot)
      if (wake.outcome !== 'started' && wake.outcome !== 'serving') {
        return {
          outcome: 'not-restarted',
          reason:
            wake.outcome === 'recovery-refused'
              ? wake.reason
              : `This host’s Omni server stopped but did not start again (${wake.outcome}); reconnect to start it.`
        }
      }
      // Restart may bind a different port than the existing forward.
      await rebuildOmnidManagedTunnel(userDataPath, environment.id)
      const dir = omnidSlotDir(slot, stopped.version)
      if (stopped.state === 'daemon-kept') {
        // A retained daemon keeps old attribution, so preserve the warning.
        return { outcome: 'not-restarted', reason: stopped.reason }
      }
      const session = parseOmnidLaunchSshSession(
        await execOmnidRemote(
          slot,
          omnidLaunchSshSessionProbeCommand(slot.host, dir, slot.userDataDir)
        )
      )
      if (session === 'exited') {
        return {
          outcome: 'not-restarted',
          reason:
            'This host’s Omni server restarted, but its terminals still belong to an SSH session ' +
            'that has ended: its terminal daemon was still running, or this connection opens a ' +
            'new SSH session for each command. Turn on SSH connection reuse for this host if ' +
            'it is off, then restart again.'
        }
      }
      return { outcome: 'restarted', environmentId: environment.id }
    }
  )
}
