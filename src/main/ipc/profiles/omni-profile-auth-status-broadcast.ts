import { BrowserWindow } from 'electron'
import {
  OMNI_PROFILE_AUTH_STATUS_CHANGED_CHANNEL,
  OMNI_PROFILE_SIGN_IN_PROGRESS_CHANGED_CHANNEL,
  type OmniCloudSignInProgress
} from '../../../shared/omni-profiles/omni-profiles'
import {
  getActiveTeamCapabilities,
  onTeamCapabilitiesInvalidated
} from '../../omni-profiles/cloud-auth/active-team-capabilities'

function broadcast(channel: string, ...args: unknown[]): void {
  for (const window of BrowserWindow.getAllWindows()) {
    if (window.isDestroyed()) {
      continue
    }
    try {
      window.webContents.send(channel, ...args)
    } catch {
      // A renderer can disappear between isDestroyed() and send().
    }
  }
}

export function broadcastOmniProfileAuthStatusChanged(): void {
  broadcast(OMNI_PROFILE_AUTH_STATUS_CHANGED_CHANNEL)
}

export function broadcastTeamPolicyChanges(): void {
  const snapshot = (): string | undefined => {
    const team = getActiveTeamCapabilities()
    return team && JSON.stringify([team.teamPolicy, team.flags])
  }
  let previous = snapshot()
  onTeamCapabilitiesInvalidated(() => {
    const next = snapshot()
    if (next !== previous) {
      previous = next
      broadcastOmniProfileAuthStatusChanged()
    }
  })
}

export function broadcastOmniProfileSignInProgressChanged(
  progress: OmniCloudSignInProgress | null
): void {
  broadcast(OMNI_PROFILE_SIGN_IN_PROGRESS_CHANGED_CHANNEL, progress)
}
