export const BASH_PROMPT_COMMAND_COMPOSITION_BLOCK = `__omni_normalize_prompt_command_part() {
  local __omni_value="$1" __omni_output_name="$2" __omni_character __omni_chunk
  local __omni_value_length=\${#1} __omni_suffix_length=0 __omni_backslash_length=0
  local __omni_output_length __omni_scan_start
  while (( __omni_value_length - __omni_suffix_length >= 1024 )); do
    __omni_scan_start=$(( __omni_value_length - __omni_suffix_length - 1024 ))
    __omni_chunk="\${__omni_value:__omni_scan_start:1024}"
    case "$__omni_chunk" in
      *[!$' \\t\\n;']*) break ;;
      *) __omni_suffix_length=$(( __omni_suffix_length + 1024 )) ;;
    esac
  done
  while (( __omni_suffix_length < __omni_value_length )); do
    __omni_character="\${__omni_value: -__omni_suffix_length - 1:1}"
    case "$__omni_character" in
      ' '|$'\\t'|$'\\n'|';') __omni_suffix_length=$(( __omni_suffix_length + 1 )) ;;
      *) break ;;
    esac
  done
  __omni_output_length=$(( \${#__omni_value} - __omni_suffix_length ))
  while (( __omni_output_length - __omni_backslash_length >= 1024 )); do
    __omni_scan_start=$(( __omni_output_length - __omni_backslash_length - 1024 ))
    __omni_chunk="\${__omni_value:__omni_scan_start:1024}"
    case "$__omni_chunk" in
      *[!\\\\]*) break ;;
      *) __omni_backslash_length=$(( __omni_backslash_length + 1024 )) ;;
    esac
  done
  while (( __omni_backslash_length < __omni_output_length )); do
    __omni_character="\${__omni_value:__omni_output_length - __omni_backslash_length - 1:1}"
    [[ "$__omni_character" == '\\' ]] || break
    __omni_backslash_length=$(( __omni_backslash_length + 1 ))
  done
  # Preserve the first separator when an odd backslash run escapes it.
  if (( __omni_suffix_length > 0 && __omni_backslash_length % 2 == 1 )); then
    __omni_suffix_length=$(( __omni_suffix_length - 1 ))
    __omni_backslash_length=0
  fi
  __omni_output_length=$(( \${#__omni_value} - __omni_suffix_length ))
  __omni_value="\${__omni_value:0:__omni_output_length}"
  # Bash 4.4-5.0 scalar prompt evaluation preserves an odd terminal backslash.
  if (( __omni_suffix_length == 0 && ((BASH_VERSINFO[0] == 4 && BASH_VERSINFO[1] >= 4) || (BASH_VERSINFO[0] == 5 && BASH_VERSINFO[1] == 0)) && __omni_backslash_length % 2 == 1 )); then
    __omni_value="$__omni_value\\\\"
  fi
  printf -v "$__omni_output_name" '%s' "$__omni_value"
}
__omni_restore_prompt_status() {
  return "$1"
}
__omni_update_user_debug_trap() {
  local __omni_debug_trap_spec="$1" __omni_unchanged_debug_trap_spec="$2"
  local __omni_debug_trap_command
  [[ "$__omni_debug_trap_spec" != "$__omni_unchanged_debug_trap_spec" ]] || return 0
  [[ "$__omni_debug_trap_spec" != "trap -- '__omni_osc133_preexec' DEBUG" ]] || return 0
  if [[ -z "$__omni_debug_trap_spec" ]]; then
    __omni_user_debug_trap=""
    unset __omni_chained_debug_trap
    return 0
  fi
  __omni_debug_trap_command="\${__omni_debug_trap_spec#trap -- }"
  __omni_debug_trap_command="\${__omni_debug_trap_command% DEBUG}"
  eval "__omni_user_debug_trap=$__omni_debug_trap_command"
  unset __omni_chained_debug_trap
}
__omni_run_user_debug_trap() {
  if [[ -n "\${__omni_user_debug_trap:-}" ]]; then
    eval "$__omni_user_debug_trap" || true
  fi
}
__omni_adopt_outer_debug_trap() {
  local __omni_debug_trap_spec="\${__omni_outer_debug_trap_spec:-}"
  unset __omni_outer_debug_trap_spec
  __omni_update_user_debug_trap "$__omni_debug_trap_spec" "trap -- '__omni_osc133_preexec' DEBUG"
}
__omni_run_prompt_command_array() {
  local __omni_exit_code="\${__omni_prompt_status:-$?}" __omni_prompt_part __omni_prompt_index __omni_user_count
  local __omni_suffix_part
  local __omni_final_prompt_command
  local __omni_in_prompt_dispatch=1 __omni_dispatching_user_prompt_command=""
  unset __omni_prompt_status
  __omni_adopt_outer_debug_trap
  trap '__omni_osc133_preexec' DEBUG
  for __omni_prompt_part in "\${__omni_prompt_command_prefix[@]+"\${__omni_prompt_command_prefix[@]}"}"; do
    if (( __omni_exit_code == 0 )); then
      eval "$__omni_prompt_part"
    else
      __omni_restore_prompt_status "$__omni_exit_code" || eval "$__omni_prompt_part"
    fi
  done
  __omni_user_count=0
  for __omni_prompt_part in "\${__omni_prompt_command_array[@]+"\${__omni_prompt_command_array[@]}"}"; do
    __omni_user_count=$(( __omni_user_count + 1 ))
  done
  for (( __omni_prompt_index = 0; __omni_prompt_index + 1 < __omni_user_count; __omni_prompt_index++ )); do
    __omni_prompt_part="\${__omni_prompt_command_array[__omni_prompt_index]}"
    __omni_dispatching_user_prompt_command=1
    if (( __omni_exit_code == 0 )); then
      eval "$__omni_prompt_part"
    else
      __omni_restore_prompt_status "$__omni_exit_code" || eval "$__omni_prompt_part"
    fi
    __omni_dispatching_user_prompt_command=""
  done
  if (( __omni_user_count > 0 )); then
    __omni_prompt_part="\${__omni_prompt_command_array[__omni_user_count - 1]}"
    # Why: keep the final user hook and Omni suffixes in one status-preserving eval.
    __omni_final_prompt_command='eval "$__omni_prompt_part"'
    for __omni_suffix_part in "\${__omni_prompt_command_suffix[@]+"\${__omni_prompt_command_suffix[@]}"}"; do
      __omni_final_prompt_command+=$'\\n'"$__omni_suffix_part"
    done
    __omni_dispatching_user_prompt_command=1
    if (( __omni_exit_code == 0 )); then
      eval "$__omni_final_prompt_command"
    else
      __omni_restore_prompt_status "$__omni_exit_code" || eval "$__omni_final_prompt_command"
    fi
    __omni_dispatching_user_prompt_command=""
  else
    for __omni_prompt_part in "\${__omni_prompt_command_suffix[@]+"\${__omni_prompt_command_suffix[@]}"}"; do
      if (( __omni_exit_code == 0 )); then
        eval "$__omni_prompt_part"
      else
        __omni_restore_prompt_status "$__omni_exit_code" || eval "$__omni_prompt_part"
      fi
    done
  fi
  return "$__omni_exit_code"
}
__omni_finish_legacy_prompt_dispatch() {
  local __omni_suffix_part
  if [[ -n "\${__omni_in_prompt_command:-}" ]]; then
    for __omni_suffix_part in "\${__omni_prompt_command_suffix[@]+"\${__omni_prompt_command_suffix[@]}"}"; do
      eval "$__omni_suffix_part"
    done
  fi
}
__omni_normalize_prompt_command() {
  [[ -z "\${__omni_prompt_command_normalized:-}" ]] || return 0
  local __omni_prompt_part
  local -a __omni_normalized=()
  for __omni_prompt_part in "\${PROMPT_COMMAND[@]+"\${PROMPT_COMMAND[@]}"}"; do
    __omni_normalize_prompt_command_part "$__omni_prompt_part" __omni_prompt_part
    [[ -n "$__omni_prompt_part" ]] && __omni_normalized+=("$__omni_prompt_part")
  done
  __omni_prompt_command_normalized=1
  if (( BASH_VERSINFO[0] > 5 || (BASH_VERSINFO[0] == 5 && BASH_VERSINFO[1] >= 1) )); then
    PROMPT_COMMAND=("\${__omni_normalized[@]+"\${__omni_normalized[@]}"}")
  else
    __omni_prompt_command_array=("\${__omni_normalized[@]+"\${__omni_normalized[@]}"}")
    __omni_prompt_command_prefix=()
    __omni_prompt_command_suffix=()
    unset PROMPT_COMMAND
    # Why: PID scope distinguishes legacy prompt dispatch from ordinary user command text.
    __omni_prompt_status_variable="__omni_prompt_status_$$"
    __omni_prompt_status_capture_command="$__omni_prompt_status_variable=\\$?"
    __omni_prompt_status_value="\\\${$__omni_prompt_status_variable}"
    # Why: a changed DEBUG trap misses the capture command, and bash <= 4.3 reverts traps set in functions.
    PROMPT_COMMAND="$__omni_prompt_status_capture_command; __omni_in_legacy_prompt_wrapper=1; __omni_prompt_status=$__omni_prompt_status_value"'; __omni_prompt_had_functrace=""; if [[ -o functrace ]]; then __omni_prompt_had_functrace=1; set +T; fi; __omni_outer_debug_trap_spec="$(trap -p DEBUG)"; [[ -z "$__omni_prompt_had_functrace" ]] || set -T; unset __omni_prompt_had_functrace; __omni_run_prompt_command_array; __omni_finish_legacy_prompt_dispatch; trap __omni_osc133_preexec DEBUG; unset __omni_in_legacy_prompt_wrapper'
  fi
}
__omni_prepend_prompt_command() {
  local command="$1"
  __omni_normalize_prompt_command
  if (( BASH_VERSINFO[0] > 5 || (BASH_VERSINFO[0] == 5 && BASH_VERSINFO[1] >= 1) )); then
    PROMPT_COMMAND=("$command" "\${PROMPT_COMMAND[@]+"\${PROMPT_COMMAND[@]}"}")
  else
    __omni_prompt_command_prefix=("$command" "\${__omni_prompt_command_prefix[@]+"\${__omni_prompt_command_prefix[@]}"}")
  fi
}
__omni_append_prompt_command() {
  local command="$1"
  __omni_normalize_prompt_command
  if (( BASH_VERSINFO[0] > 5 || (BASH_VERSINFO[0] == 5 && BASH_VERSINFO[1] >= 1) )); then
    PROMPT_COMMAND+=("$command")
  else
    __omni_prompt_command_suffix+=("$command")
  fi
}`
