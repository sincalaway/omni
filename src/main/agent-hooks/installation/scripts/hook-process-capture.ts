/** Capture before Omni inserts its managed-script shell. */
export const HOOK_PARENT_CAPTURE = 'OMNI_HOOK_AGENT_PID="${PPID:-}"; export OMNI_HOOK_AGENT_PID; '

// Uncached, as no builtin tells a reused PID from its old process: Linux reads /proc, macOS runs only ps.
export function buildHookProcessCapture(): string[] {
  return [
    'omni_agent_process= omni_agent_pid="${OMNI_HOOK_AGENT_PID:-}"',
    // Field 2 after the command name is ppid; field 20 is the start time in clock ticks since boot.
    'omni_agent_stat_fields() { omni_agent_ppid=${2-}; omni_agent_start=${20-}; }',
    '[ -z "${OMNI_PANE_KEY:-}" ] || case "$omni_agent_pid" in ""|*[!0-9]*) ;; *)',
    '  if [ -r "/proc/$omni_agent_pid/stat" ]; then',
    '    omni_agent_stat= omni_agent_line= omni_agent_boot= omni_agent_start= omni_agent_ppid= omni_agent_cmdline=',
    // Read to EOF: a command name may contain a newline, and the strip below takes the last ") ".
    '    while IFS= read -r omni_agent_line || [ -n "$omni_agent_line" ]; do omni_agent_stat="$omni_agent_stat$omni_agent_line "; omni_agent_line=; done 2>/dev/null < "/proc/$omni_agent_pid/stat"',
    '    omni_agent_stat_fields ${omni_agent_stat##*) }',
    // agy runs hooks via `sh -c`; a shell that forks for it leaves $PPID on that short-lived wrapper.
    '    case "${omni_agent_stat%%) *}" in *" (sh"|*" (dash"|*" (bash"|*" (zsh")',
    '      while IFS= read -r omni_agent_line || [ -n "$omni_agent_line" ]; do omni_agent_cmdline="$omni_agent_cmdline$omni_agent_line "; omni_agent_line=; done 2>/dev/null < "/proc/$omni_agent_pid/cmdline"',
    '      case "$omni_agent_cmdline" in *OMNI_HOOK_AGENT_PID=*)',
    '        case "$omni_agent_ppid" in ""|0|1|*[!0-9]*) ;; *)',
    '          if [ -r "/proc/$omni_agent_ppid/stat" ]; then',
    '            omni_agent_pid=$omni_agent_ppid omni_agent_stat= omni_agent_line= omni_agent_start=',
    '            while IFS= read -r omni_agent_line || [ -n "$omni_agent_line" ]; do omni_agent_stat="$omni_agent_stat$omni_agent_line "; omni_agent_line=; done 2>/dev/null < "/proc/$omni_agent_pid/stat"',
    '            omni_agent_stat_fields ${omni_agent_stat##*) }',
    '          fi ;; esac ;; esac ;; esac',
    '    IFS= read -r omni_agent_boot 2>/dev/null < /proc/sys/kernel/random/boot_id',
    '    case "$omni_agent_start" in ""|*[!0-9]*) ;; *)',
    '      [ -z "$omni_agent_boot" ] || omni_agent_process="{\\"pid\\":$omni_agent_pid,\\"platform\\":\\"linux\\",\\"startTime\\":\\"$omni_agent_boot:$omni_agent_start\\"}" ;; esac',
    // Bash sets OSTYPE on macOS; other shells still ask uname.
    '  elif case "${OSTYPE-}" in darwin*) ;; *) [ "$(uname -s 2>/dev/null)" = Darwin ] ;; esac; then',
    '    omni_agent_cmdline=$(exec /bin/ps -p "$omni_agent_pid" -o ppid=,args= 2>/dev/null)',
    '    omni_agent_cmdline=${omni_agent_cmdline#"${omni_agent_cmdline%%[! ]*}"}',
    '    omni_agent_ppid=${omni_agent_cmdline%% *}',
    '    omni_agent_cmdline=${omni_agent_cmdline#* }',
    '    omni_agent_cmdline=${omni_agent_cmdline#"${omni_agent_cmdline%%[! ]*}"}',
    // Match the shell on argv[0] only: an agent's prompt in its args can quote this wrapper.
    '    case "${omni_agent_cmdline%% *}" in sh|*/sh|dash|*/dash|bash|*/bash|zsh|*/zsh)',
    '      case "$omni_agent_cmdline" in *OMNI_HOOK_AGENT_PID=*)',
    '        case "$omni_agent_ppid" in ""|0|1|*[!0-9]*) ;; *) omni_agent_pid=$omni_agent_ppid ;; esac ;; esac ;; esac',
    // Match the host probe's timezone when comparing local-time lstart strings.
    '    omni_agent_start=$(TZ=UTC0 LC_ALL=C exec /bin/ps -p "$omni_agent_pid" -o lstart= 2>/dev/null)',
    '    omni_agent_start=${omni_agent_start#"${omni_agent_start%%[! ]*}"}',
    '    omni_agent_start=${omni_agent_start%"${omni_agent_start##*[! ]}"}',
    '    [ -z "$omni_agent_start" ] || omni_agent_process="{\\"pid\\":$omni_agent_pid,\\"platform\\":\\"darwin\\",\\"startTime\\":\\"$omni_agent_start\\"}"',
    '  fi ;;',
    'esac',
    ...buildHookTmuxPaneCapture()
  ]
}

/** A tmux pane's own server, socket and pane id: a hook from inside tmux names a conversation its
 *  server, not the Omni pane, keeps alive; also a lookup hint for the host's attachment check. */
export function buildHookTmuxPaneCapture(): string[] {
  return [
    'omni_tmux_pane=',
    'case "${TMUX_PANE:-}" in %[0-9]*) [ -z "${TMUX:-}" ] || omni_tmux_pane="$TMUX_PANE ${TMUX%,*,*}" ;; esac',
    '[ "$omni_tmux_pane" != "${OMNI_INHERITED_TMUX:-}" ] || omni_tmux_pane='
  ]
}
