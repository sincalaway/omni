/**
 * A WSL bridge sh/dash/ash pane's ENV file (read once, by interactive shells only, after the login
 * profile). It first hands ENV back to the user's own value, so children see theirs, and sources it.
 * Then, inside WSL, it prefixes PS1 with the folder report; dash has no prompt hook, so the report
 * runs in a command substitution and re-encodes $PWD byte by byte every prompt. bash and busybox
 * ash (fancy prompt, on in Alpine's and Debian's builds) get it inside \\[ \\] so the invisible bytes
 * do not count toward the prompt's width; dash has no line editor to miscount, and would print \\[.
 */
export const SH_WSL_ENV_FILE = `# Omni WSL bridge sh ENV: restore the user's ENV, then report the folder (OSC 7) at each prompt.
if [ -n "\${OMNI_WSL_USER_ENV:-}" ]; then
  ENV=$OMNI_WSL_USER_ENV
  unset OMNI_WSL_USER_ENV
  # The shell expands ENV's value before reading it; a here-document does the same without
  # parsing the user's quotes as shell syntax.
  eval "IFS= read -r __omni_user_env <<__OMNI_USER_ENV_EOF
$ENV
__OMNI_USER_ENV_EOF
"
  if [ -r "$__omni_user_env" ]; then
    . "$__omni_user_env"
  fi
  unset __omni_user_env
else
  unset ENV OMNI_WSL_USER_ENV
fi
if [ -n "\${WSL_DISTRO_NAME:-}" ]; then
  __omni_wsl_cwd_report() {
    LC_ALL=C
    __omni_p=$PWD
    __omni_e=
    while [ -n "$__omni_p" ]; do
      __omni_r=\${__omni_p#?}
      __omni_c=\${__omni_p%"$__omni_r"}
      __omni_p=$__omni_r
      case $__omni_c in
        [A-Za-z0-9/._~-]) __omni_e=$__omni_e$__omni_c ;;
        *) __omni_e=$__omni_e$(printf '%%%02X' $(( $(printf '%d' "'$__omni_c") & 255 ))) ;;
      esac
    done
    printf '\\033]7;file://%s\\007' "$__omni_e"
  }
  case $PS1 in
    *__omni_wsl_cwd_report*) ;;
    *)
      if [ -n "\${BASH_VERSION:-}" ] || [ -n "\${BB_ASH_VERSION:-}" ]; then
        PS1='\\[$(__omni_wsl_cwd_report)\\]'"$PS1"
      else
        PS1='$(__omni_wsl_cwd_report)'"$PS1"
      fi
      ;;
  esac
fi
`
