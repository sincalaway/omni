// Encode only on folder changes; re-send each prompt so a child shell's report cannot stick.
export const BASH_CWD_REPORT_BLOCK = `__omni_osc133_cwd_report() {
  if [[ -n "\${MSYSTEM:-}" && -z "\${WSL_DISTRO_NAME:-}" ]]; then
    # Virtual MSYS mounts need a native path probe; never publish them as Windows root folders.
    case "$PWD" in /[A-Za-z]|/[A-Za-z]/*|//*) ;; *) return 0 ;; esac
  fi
  if [[ "$PWD" != "\${__omni_cwd_reported-}" ]]; then
    __omni_cwd_reported=$PWD
    local LC_ALL=C __omni_e= __omni_c __omni_i
    for (( __omni_i = 0; __omni_i < \${#PWD}; __omni_i++ )); do
      __omni_c=\${PWD:__omni_i:1}
      case $__omni_c in
        [A-Za-z0-9/._~-]) __omni_e+=$__omni_c ;;
        *) builtin printf -v __omni_c '%d' "'$__omni_c"; builtin printf -v __omni_c '%%%02X' $(( __omni_c & 255 )); __omni_e+=$__omni_c ;;
      esac
    done
    if [[ -n "\${MSYSTEM:-}" && -z "\${WSL_DISTRO_NAME:-}" && "$__omni_e" != //* ]]; then
      __omni_e="/\${__omni_e:1:1}:/\${__omni_e:3}"
    fi
    __omni_cwd_encoded=$__omni_e
  fi
  builtin printf '\\033]7;file://localhost%s\\007' "\${__omni_cwd_encoded-}"
}`

export const ZSH_CWD_REPORT_BLOCK = `__omni_cwd_report() {
  builtin emulate -L zsh
  builtin setopt no_multibyte
  if [[ $PWD != \${__omni_cwd_reported-} ]]; then
    builtin typeset -g __omni_cwd_reported=$PWD
    local __omni_e= __omni_c __omni_i
    for (( __omni_i = 1; __omni_i <= $#PWD; __omni_i++ )); do
      __omni_c=$PWD[__omni_i]
      case $__omni_c in
        ([A-Za-z0-9/._~-]) __omni_e+=$__omni_c ;;
        (*) builtin printf -v __omni_c '%d' "'$__omni_c"; builtin printf -v __omni_c '%%%02X' $(( __omni_c & 255 )); __omni_e+=$__omni_c ;;
      esac
    done
    builtin typeset -g __omni_cwd_encoded=$__omni_e
  fi
  builtin printf '\\033]7;file://localhost%s\\007' "\${__omni_cwd_encoded-}"
}`
