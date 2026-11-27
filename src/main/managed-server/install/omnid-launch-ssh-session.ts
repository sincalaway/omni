/** macOS pins Local Network attribution at spawn: SSH-launched terminals can lose LAN access after sshd-session exits (#25934; Apple TN3179). Record the nearest session plus start time and matching slot PID; preserve earlier attribution while a live terminal daemon survives omnid restarts. */
import { quotePosixShell } from '../../../shared/shell/launch/shell-argument-quoting'
import { joinRemotePath, type RemoteHostPlatform } from '../../ssh/remote-host/ssh-remote-platform'
import { OMNID_PID_FILENAME } from './omnid-remote-host-support'

export const OMNID_LAUNCH_SSH_SESSION_FILENAME = '.omnid-launch-ssh-session'

const LOCAL_NETWORK_PRIVACY_MAJOR = 15
// Bounds the ancestor walk; real chains are a few processes deep.
const MAX_ANCESTOR_DEPTH = 32

export function recordsOmnidLaunchSshSession(host: RemoteHostPlatform): boolean {
  return host.os === 'darwin'
}

/** Choose the nearest sshd ancestor, which exits with this session; a listener farther up would remain alive. */
export function omnidSshSessionAncestorShellFunction(): string {
  return (
    'omnid_ssh_session() { omnid_sp=$1; omnid_si=0; ' +
    `while [ "$omnid_si" -lt ${MAX_ANCESTOR_DEPTH} ]; do ` +
    'case "$omnid_sp" in "" | *[!0-9]* | 0 | 1) return 1;; esac; ' +
    'omnid_sc=$(ps -o comm= -p "$omnid_sp" 2>/dev/null) || return 1; ' +
    'case "${omnid_sc##*/}" in sshd*) ' +
    'omnid_ss=$(ps -o lstart= -p "$omnid_sp" 2>/dev/null) || return 1; ' +
    // Why unquoted: normalizes lstart's padding so a later read compares equal.
    'echo "$omnid_sp" $omnid_ss; return 0;; esac; ' +
    'omnid_sp=$(ps -o ppid= -p "$omnid_sp" 2>/dev/null | tr -d " "); ' +
    'omnid_si=$((omnid_si + 1)); done; return 1; };'
  )
}

/** Capture before detach without failing launch. */
export function captureOmnidLaunchSshSessionCommand(): string {
  return (
    `${omnidSshSessionAncestorShellFunction()} ` +
    'omnid_session=$(omnid_ssh_session "$$" 2>/dev/null) || omnid_session=;'
  )
}

function recordPath(host: RemoteHostPlatform, userDataDir: string): string {
  return quotePosixShell(joinRemotePath(host, userDataDir, OMNID_LAUNCH_SSH_SESSION_FILENAME))
}

/** Return 0 for this root's live daemon, 1 for absence, 2 for unreadable argv; PID files alone may name recycled processes. */
function liveDaemonShellFunction(host: RemoteHostPlatform, userDataDir: string): string {
  const daemonDir = quotePosixShell(joinRemotePath(host, userDataDir, 'daemon'))
  return (
    `omnid_daemon_live() { omnid_ddir=${daemonDir}; for omnid_df in "$omnid_ddir"/daemon-v*.pid; do ` +
    '[ -f "$omnid_df" ] || continue; ' +
    'omnid_dp=$(sed -n \'s/.*"pid":\\([0-9][0-9]*\\).*/\\1/p\' "$omnid_df" | head -n 1); ' +
    '[ -n "$omnid_dp" ] || continue; ' +
    'kill -0 "$omnid_dp" 2>/dev/null || continue; ' +
    'omnid_da=$(ps -o args= -p "$omnid_dp" 2>/dev/null); [ -n "$omnid_da" ] || return 2; ' +
    'case "$omnid_da" in *daemon-entry*"$omnid_ddir"* | *"$omnid_ddir"*daemon-entry*) return 0;; esac; ' +
    'done; return 1; };'
  )
}

/** After recording $!, preserve the live daemon's earlier session; otherwise record this launch's session. */
export function writeOmnidLaunchSshSessionCommand(
  host: RemoteHostPlatform,
  userDataDir: string
): string {
  const file = recordPath(host, userDataDir)
  return (
    // First-deploy detach may run before omnid creates its data root.
    `{ omnid_bg=$!; ( umask 077; mkdir -p ${quotePosixShell(userDataDir)} ); ` +
    `${liveDaemonShellFunction(host, userDataDir)} ` +
    'omnid_daemon_live; omnid_dl=$?; ' +
    'if [ "$omnid_dl" = 0 ]; then ' +
    `omnid_prev=$(cat ${file}); rm -f ${file}; set -- $omnid_prev; ` +
    `[ "$#" -lt 3 ] || { shift; ( umask 077; echo "$omnid_bg" "$@" > ${file} ); }; ` +
    // Unreadable daemon identity leaves attribution unknown, never assigned to this launch.
    `elif [ "$omnid_dl" = 2 ]; then rm -f ${file}; ` +
    `else rm -f ${file}; [ -z "$omnid_session" ] || ` +
    `( umask 077; echo "$omnid_bg" $omnid_session > ${file} ); fi; :; } 2>/dev/null`
  )
}

export function omnidLaunchSshSessionProbeCommand(
  host: RemoteHostPlatform,
  remoteInstallDir: string,
  userDataDir: string
): string {
  const file = recordPath(host, userDataDir)
  const pidFile = quotePosixShell(joinRemotePath(host, remoteInstallDir, OMNID_PID_FILENAME))
  return [
    'omnid_mac=$(sw_vers -productVersion 2>/dev/null) || { echo NOT_APPLICABLE; exit 0; };',
    'omnid_major=${omnid_mac%%.*};',
    'case "$omnid_major" in "" | *[!0-9]*) echo UNVERIFIABLE; exit 0;; esac;',
    `[ "$omnid_major" -ge ${LOCAL_NETWORK_PRIVACY_MAJOR} ] || { echo NOT_APPLICABLE; exit 0; };`,
    `omnid_rec=$(cat ${file} 2>/dev/null) || { echo NOT_RECORDED; exit 0; };`,
    `omnid_pid=$(cat ${pidFile} 2>/dev/null);`,
    'set -- $omnid_rec;',
    'case "$1:$2" in *[!0-9:]* | :* | *:) echo NOT_RECORDED; exit 0;; esac;',
    '[ "$1" = "$omnid_pid" ] || { echo NOT_RECORDED; exit 0; };',
    'omnid_sshd=$2; shift 2; omnid_want=$*;',
    // A ps that can't list this shell can't prove another process absent.
    'ps -o pid= -p "$$" >/dev/null 2>&1 || { echo UNVERIFIABLE; exit 0; };',
    'omnid_now=$(ps -o lstart= -p "$omnid_sshd" 2>/dev/null); omnid_now=$(echo $omnid_now);',
    // A reused PID with another start time is a different process: the session is gone.
    'if [ -z "$omnid_now" ] || [ "$omnid_now" != "$omnid_want" ]; then echo EXITED; else echo LIVE; fi'
  ].join(' ')
}

/** `not-recorded` covers older launches and clients: the condition is unknown, never assumed. */
export type OmnidLaunchSshSession =
  | 'live'
  | 'exited'
  | 'unverifiable'
  | 'not-recorded'
  | 'not-applicable'

export function parseOmnidLaunchSshSession(output: string): OmnidLaunchSshSession {
  switch (output.trim().split('\n').pop()?.trim() ?? '') {
    case 'LIVE':
      return 'live'
    case 'EXITED':
      return 'exited'
    case 'NOT_RECORDED':
      return 'not-recorded'
    case 'NOT_APPLICABLE':
      return 'not-applicable'
    default:
      return 'unverifiable'
  }
}
