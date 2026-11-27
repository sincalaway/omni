/** Whether any process runs from an omnid slot: its server, or a terminal daemon a candidate spawned there, which outlives the candidate's stop. */
import { quotePosixShell } from '../../../shared/shell/launch/shell-argument-quoting'
import { posixProcessArgsShellFunction } from '../../managed-server/install/omnid-remote-host-support'
import { isOmnidInstallDirLive } from '../../managed-server/install/omnid-remote-gc'
import {
  execCommand,
  isUnconfirmedSshCommandTermination
} from '../../ssh/remote-exec/remote-exec-command'
import { joinRemotePath, type RemoteHostPlatform } from '../../ssh/remote-host/ssh-remote-platform'
import type { OmnidSlotOptions } from '../../managed-server/activation/omnid-recovery-slot'

// Every shell running this probe carries it in argv, so the probe never counts itself.
const PROBE_MARKER = '__OMNI_SLOT_PROCESS_PROBE__'

/** Prints LIVE, DEAD or UNKNOWN; anything unreadable is UNKNOWN. */
export function wslOmnidSlotProcessProbeCommand(
  host: RemoteHostPlatform,
  slotDir: string,
  userDataDir: string
): string {
  const slot = quotePosixShell(`${slotDir.replace(/\/+$/u, '')}/`)
  const daemonDir = quotePosixShell(joinRemotePath(host, userDataDir, 'daemon'))
  const inSlot =
    'grep -F -e "$omnid_slot" -e "$omnid_real/" | ' + `grep -vF -- ${PROBE_MARKER} | grep -q .`
  return [
    `omnid_slot=${slot}; omnid_ddir=${daemonDir}; : ${PROBE_MARKER};`,
    // Node realpaths its entry, so a daemon behind a symlinked home names the resolved slot.
    'omnid_real=$(cd "$omnid_slot" 2>/dev/null && pwd -P) && [ -n "$omnid_real" ] || { echo UNKNOWN; exit 0; };',
    posixProcessArgsShellFunction(),
    // A live daemon whose pid file names it must be identified, not skipped.
    'for omnid_df in "$omnid_ddir"/daemon-v*.pid; do [ -f "$omnid_df" ] || continue;',
    'omnid_dp=$(sed -n \'s/.*"pid":\\([0-9][0-9]*\\).*/\\1/p\' "$omnid_df" | head -n 1);',
    '[ -n "$omnid_dp" ] || continue; kill -0 "$omnid_dp" 2>/dev/null || continue;',
    'omnid_da=$(omnid_args "$omnid_dp") || { echo UNKNOWN; exit 0; };',
    `printf '%s\\n' "$omnid_da" | ${inSlot} && { echo LIVE; exit 0; };`,
    'done;',
    // Capture first so the filters below never list themselves.
    'if omnid_all=$(ps -ww -eo args= 2>/dev/null) && [ -n "$omnid_all" ]; then :;',
    'elif [ -r /proc/self/cmdline ]; then',
    'omnid_all=$(for omnid_p in /proc/[0-9]*; do tr "\\000" " " < "$omnid_p/cmdline" 2>/dev/null; echo; done);',
    'else echo UNKNOWN; exit 0; fi;',
    `if printf '%s\\n' "$omnid_all" | ${inSlot}; then echo LIVE; else echo DEAD; fi`
  ].join(' ')
}

/** True unless both the server's pid file and a process scan prove nothing runs from the slot. */
export async function isWslOmnidSlotInUse(
  slot: OmnidSlotOptions,
  slotDir: string
): Promise<boolean> {
  if (await isOmnidInstallDirLive(slot, slotDir)) {
    return true
  }
  try {
    const answer = await execCommand(
      slot.conn,
      wslOmnidSlotProcessProbeCommand(slot.host, slotDir, slot.userDataDir),
      { wrapCommand: true, signal: slot.signal }
    )
    return answer.trim().split('\n').at(-1)?.trim() !== 'DEAD'
  } catch (error) {
    if (isUnconfirmedSshCommandTermination(error)) {
      throw error
    }
    return true
  }
}
