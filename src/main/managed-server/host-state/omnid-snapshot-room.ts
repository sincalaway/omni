/** Check snapshot room before stopping a serving incumbent (#30491). */
import { omnidRemoteBaseDir } from '../install/omnid-remote-windows-node'
import { execOmnidRemoteOr } from '../install/omnid-remote-runtime-control'
import {
  OMNID_STATE_SNAPSHOT_DIR,
  type OmnidActivationRecord
} from '../activation/omnid-activation-record'
import {
  omnidSnapshotShortfallKb,
  omnidSnapshotShortfallMessage,
  omnidSnapshotSpaceCommand,
  parseOmnidSnapshotSpace
} from './omnid-state-snapshot-space'
import { joinRemotePath } from '../../ssh/remote-host/ssh-remote-platform'
import { isUnconfirmedSshCommandTermination } from '../../ssh/remote-exec/remote-exec-command'
import type { OmnidSlotOptions } from '../activation/omnid-recovery-slot'

export const OMNID_SNAPSHOT_SPACE_INSUFFICIENT_CODE = 'omnid_snapshot_space_insufficient'

export function omnidSnapshotsRoot(options: Pick<OmnidSlotOptions, 'host' | 'remoteHome'>): string {
  return joinRemotePath(
    options.host,
    omnidRemoteBaseDir(options.host, options.remoteHome),
    OMNID_STATE_SNAPSHOT_DIR
  )
}

/** Unknown room proceeds to authoritative capture; return a refusal only for proven insufficient space. */
export async function omnidSnapshotRoomRefusal(
  options: OmnidSlotOptions,
  record: OmnidActivationRecord,
  fullVersion: string
): Promise<string | null> {
  const baseDir = omnidRemoteBaseDir(options.host, options.remoteHome)
  const command = omnidSnapshotSpaceCommand(
    options.host,
    options.userDataDir,
    omnidSnapshotsRoot(options),
    baseDir,
    record.snapshot ? [record.snapshot.dirName] : []
  )
  if (!command) {
    return null
  }
  const space = parseOmnidSnapshotSpace(await measureRoom(options, command))
  const shortfall = omnidSnapshotShortfallKb(space)
  return space && shortfall !== null
    ? omnidSnapshotShortfallMessage(space, shortfall, {
        userDataDir: options.userDataDir,
        baseDir,
        fullVersion,
        active: record.active
      })
    : null
}

async function measureRoom(options: OmnidSlotOptions, command: string): Promise<string> {
  try {
    return await execOmnidRemoteOr(options, command)
  } catch (error) {
    // Unconfirmed read-only cleanup leaves room unknown; capture decides, unless caller cancelled.
    if (isUnconfirmedSshCommandTermination(error) && !options.signal?.aborted) {
      return ''
    }
    throw error
  }
}
