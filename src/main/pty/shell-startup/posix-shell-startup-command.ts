import { basename, win32 as pathWin32 } from 'node:path'

export const POSIX_SHELL_STARTUP_COMMAND_ENV = 'OMNI_POSIX_SHELL_STARTUP_COMMAND'

export function supportsPosixShellStartupCommand(shellPath: string): boolean {
  const shellName = pathWin32.basename(basename(shellPath)).toLowerCase()
  return shellName === 'bash' || shellName === 'zsh' || shellName === 'fish'
}

export function getBashStartupCommandPromptBlock(): string {
  return `if [[ \${${POSIX_SHELL_STARTUP_COMMAND_ENV}+present} == present ]]; then
  __omni_remove_startup_command_prompt_hook() {
    local __omni_item
    local -a __omni_remaining=()
    if (( BASH_VERSINFO[0] > 5 || (BASH_VERSINFO[0] == 5 && BASH_VERSINFO[1] >= 1) )); then
      for __omni_item in "\${PROMPT_COMMAND[@]+"\${PROMPT_COMMAND[@]}"}"; do
        [[ "$__omni_item" == "__omni_run_startup_command" ]] || __omni_remaining+=("$__omni_item")
      done
      PROMPT_COMMAND=("\${__omni_remaining[@]+"\${__omni_remaining[@]}"}")
    else
      for __omni_item in "\${__omni_prompt_command_suffix[@]+"\${__omni_prompt_command_suffix[@]}"}"; do
        [[ "$__omni_item" == "__omni_run_startup_command" ]] || __omni_remaining+=("$__omni_item")
      done
      __omni_prompt_command_suffix=("\${__omni_remaining[@]+"\${__omni_remaining[@]}"}")
    fi
  }
  __omni_run_startup_command() {
    local __omni_command="$${POSIX_SHELL_STARTUP_COMMAND_ENV}" __omni_status
    unset ${POSIX_SHELL_STARTUP_COMMAND_ENV}
    __omni_remove_startup_command_prompt_hook
    unset -f __omni_remove_startup_command_prompt_hook
    builtin history -s "$__omni_command" 2>/dev/null || true
    builtin printf '%s\n' "$__omni_command"
    eval "$__omni_command"
    __omni_status=$?
    unset -f __omni_run_startup_command
    return "$__omni_status"
  }
  __omni_append_prompt_command "__omni_run_startup_command"
fi`
}
