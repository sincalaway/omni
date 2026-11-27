import { BASH_CWD_REPORT_BLOCK } from '../../pty/shell-startup/shell-cwd-report'
/** Bash has one --rcfile wrapper, so login startup, OSC hooks and readiness share this file. */
import { BASH_PROMPT_COMMAND_COMPOSITION_BLOCK } from '../../pty/shell-startup/bash-prompt-command-composition'
import { OMNI_CLI_POSIX_PATH_RESTORE } from '../../../shared/shell/launch/omni-cli-shell-path'
import { MANAGED_DATA_ACCOUNT_POSIX_RESTORE } from '../../../shared/shell/launch/agents/managed-data-account-shell'
import { WSL_MANAGED_CLI_PATH_RESTORE } from '../../wsl/execution/wsl-managed-cli-path-restore'
import { getPosixOmpShellWrapper } from '../../pty/shell-startup/omp-shell-wrapper'
import { getPosixCodexShellLaunchPreflight } from '../../../shared/shell/launch/agents/codex-shell-function'
import { getPosixClaudeShellFunction } from '../../../shared/shell/launch/agents/claude-shell-function'
import { getBashStartupCommandPromptBlock } from '../../pty/shell-startup/posix-shell-startup-command'
import {
  BASH_FEATURE_CHANNEL_BLOCK,
  SHELL_STARTUP_IDENTITY_MARKER_BLOCK
} from '../../pty/shell-startup/shell-templates'
import { SHELL_READY_MARKER_ESCAPED } from './local-pty-shell-ready-marker'

export function getBashShellReadyRcfileContent(): string {
  return `# Omni bash shell-ready wrapper
${BASH_FEATURE_CHANNEL_BLOCK}
${SHELL_STARTUP_IDENTITY_MARKER_BLOCK}
# Consume feature selection before startup files can inherit it into children.
__omni_ready_marker=""
__omni_has_feature ready && __omni_ready_marker=1
unset _omni_shell_features
unset -f __omni_has_feature
[[ -f /etc/profile ]] && source /etc/profile
if [[ -f "$HOME/.bash_profile" ]]; then
  source "$HOME/.bash_profile"
elif [[ -f "$HOME/.bash_login" ]]; then
  source "$HOME/.bash_login"
elif [[ -f "$HOME/.profile" ]]; then
  source "$HOME/.profile"
fi
# Older readline needs explicit bracketed paste so multiline prompts do not submit each newline.
[[ $- == *i* ]] && bind 'set enable-bracketed-paste on' 2>/dev/null
# Login profiles may already source .bashrc; sourcing it again would duplicate PATH, hooks and prompt setup.
__omni_restore_agent_teams_path() {
  [[ -n "\${OMNI_AGENT_TEAMS_SHIM_DIR:-}" ]] || return 0
  case "$PATH" in
    "\${OMNI_AGENT_TEAMS_SHIM_DIR}"|"\${OMNI_AGENT_TEAMS_SHIM_DIR}:"*) return 0 ;;
  esac
  export PATH="\${OMNI_AGENT_TEAMS_SHIM_DIR}:$PATH"
}
__omni_restore_agent_teams_path
${OMNI_CLI_POSIX_PATH_RESTORE}
${WSL_MANAGED_CLI_PATH_RESTORE}
# Restore Omni-managed config after user startup files may override it.
[[ -n "\${OMNI_OPENCODE_CONFIG_DIR:-}" ]] && export OPENCODE_CONFIG_DIR="\${OMNI_OPENCODE_CONFIG_DIR}"
${MANAGED_DATA_ACCOUNT_POSIX_RESTORE}
[[ -n "\${OMNI_MIMOCODE_CONFIG_DIR:-}" ]] && export MIMOCODE_CONFIG_DIR="\${OMNI_MIMOCODE_CONFIG_DIR}"
${getPosixOmpShellWrapper()}
# Profile scripts must not replace Omni's runtime CODEX_HOME.
[[ -n "\${OMNI_CODEX_HOME:-}" ]] && export CODEX_HOME="\${OMNI_CODEX_HOME}"
${getPosixCodexShellLaunchPreflight() + getPosixClaudeShellFunction()}
${BASH_CWD_REPORT_BLOCK}
# OSC 133 C/D clears agent status after interrupted CLIs exit without sending Stop/SessionEnd hooks.
__omni_initializing_wrapper=1
__omni_osc133_precmd() {
  local exit_code=$?
  __omni_in_prompt_command=1
  __omni_osc133_cwd_report
  if [[ -n "\${__omni_in_command:-}" ]]; then
    printf "\\033]133;D;%s\\007" "$exit_code"
    unset __omni_in_command
  fi
  printf "\\033]133;A\\007"
  return "$exit_code"
}
__omni_osc133_prompt_done() {
  unset __omni_in_prompt_command
  __omni_adopt_outer_debug_trap
  trap '__omni_osc133_preexec' DEBUG
}
__omni_osc133_preexec() {
  if [[ -n "\${__omni_prompt_status_capture_command:-}" && "$BASH_COMMAND" == "$__omni_prompt_status_capture_command" ]]; then
    unset __omni_initial_prompt
    __omni_in_legacy_prompt_wrapper=1
    return 0
  fi
  if [[ -n "\${__omni_initializing_wrapper:-}\${__omni_in_debug_capture:-}\${__omni_initial_prompt:-}\${__omni_in_prompt_dispatch:-}\${__omni_in_legacy_prompt_wrapper:-}\${__omni_in_prompt_command:-}" ]]; then
    [[ -z "\${__omni_initializing_wrapper:-}\${__omni_in_debug_capture:-}" ]] || return 0
    if [[ -n "\${__omni_initial_prompt:-}" && "$BASH_COMMAND" == "__omni_osc133_precmd" ]]; then
      unset __omni_initial_prompt; return 0
    fi
    if [[ -n "\${__omni_in_prompt_dispatch:-}" ]]; then
      [[ -n "\${__omni_dispatching_user_prompt_command:-}" ]] || return 0
      if [[ "\${FUNCNAME[1]:-}" == "__omni_run_prompt_command_array" ]]; then
        case "$BASH_COMMAND" in
          '(( __omni_exit_code == 0 ))'|'__omni_restore_prompt_status "$__omni_exit_code"'|'eval "$__omni_prompt_part"'|'eval "$__omni_final_prompt_command"'|__omni_dispatching_user_prompt_command=*|__omni_osc133_precmd|__omni_osc133_prompt_done|__omni_prompt_mark) return 0 ;;
        esac
      fi
    elif [[ "\${FUNCNAME[1]:-}" == "__omni_run_prompt_command_array" || "$BASH_COMMAND" == "__omni_run_prompt_command_array" ]]; then
      return 0
    fi
    [[ -z "\${__omni_in_legacy_prompt_wrapper:-}" || -n "\${__omni_dispatching_user_prompt_command:-}" ]] || return 0
    if [[ -n "\${__omni_in_prompt_command:-}" && "$BASH_COMMAND" == "__omni_in_debug_capture=1" ]]; then
      return 0
    fi
  fi
  case "\${FUNCNAME[1]:-}" in __omni_osc133_*|__omni_prompt_mark|__omni_restore_prompt_status) return 0 ;; esac
  case "$BASH_COMMAND" in __omni_osc133_precmd|__omni_osc133_prompt_done|__omni_prompt_mark) return 0 ;; esac
  __omni_run_user_debug_trap
  [[ -z "\${__omni_in_prompt_command:-}" ]] || return 0
  [[ -z "\${__omni_in_command:-}" ]] || return 0
  # DEBUG runs per simple command; chained traps may reenter for the same foreground command.
  printf "\\033]133;C\\007"
  __omni_in_command=1
}
# Capture $? before the user's PROMPT_COMMAND chain mutates it.
${BASH_PROMPT_COMMAND_COMPOSITION_BLOCK}
__omni_prepend_prompt_command "__omni_osc133_precmd"
# Mark readiness after user prompt setup without rerunning startup files.
if [[ -n "$__omni_ready_marker" ]]; then
  __omni_prompt_mark() {
    printf "${SHELL_READY_MARKER_ESCAPED}"
  }
  __omni_append_prompt_command "__omni_prompt_mark"
fi
__omni_append_prompt_command '__omni_in_debug_capture=1; __omni_prompt_had_functrace=""; if [[ -o functrace ]]; then __omni_prompt_had_functrace=1; set +T; fi; __omni_outer_debug_trap_spec="$(trap -p DEBUG)"; [[ -z "$__omni_prompt_had_functrace" ]] || set -T; unset __omni_prompt_had_functrace __omni_in_debug_capture'
__omni_append_prompt_command "__omni_osc133_prompt_done"
${getBashStartupCommandPromptBlock()}
__omni_had_functrace=""
[[ -o functrace ]] && __omni_had_functrace=1
set +T
__omni_debug_trap_spec="$(trap -p DEBUG)"
[[ -z "$__omni_had_functrace" ]] || set -T
if [[ -n "$__omni_debug_trap_spec" && "$__omni_debug_trap_spec" != "trap -- '__omni_osc133_preexec' DEBUG" ]]; then
  __omni_debug_trap_command="\${__omni_debug_trap_spec#trap -- }"
  __omni_debug_trap_command="\${__omni_debug_trap_command% DEBUG}"
  eval "__omni_user_debug_trap=$__omni_debug_trap_command"
fi
unset __omni_debug_trap_spec __omni_debug_trap_command __omni_had_functrace
unset -f __omni_normalize_prompt_command_part __omni_normalize_prompt_command __omni_prepend_prompt_command __omni_append_prompt_command
unset __omni_prompt_command_normalized
# Arm DEBUG after wrapper setup to avoid fake foreground C/D events before the first prompt.
__omni_initial_prompt=1
trap '__omni_osc133_preexec' DEBUG
unset __omni_initializing_wrapper
`
}
