/** Leads PATH with the managed WSL CLI after startup files ran; an unusable CLI only warns. */
export const WSL_MANAGED_CLI_PATH_RESTORE = `if [ -n "\${OMNI_WSL_CLI_DIR:-}" ]; then
  if [ -x "$OMNI_WSL_CLI_DIR/\${OMNI_CLI_COMMAND:-}" ]; then
    export PATH="$OMNI_WSL_CLI_DIR\${PATH:+:$PATH}"
  else
    printf 'Omni CLI unavailable: cannot run %s. Check WSL Windows-drive mount options.\\n' "$OMNI_WSL_CLI_DIR/\${OMNI_CLI_COMMAND:-}" >&2
  fi
fi`
