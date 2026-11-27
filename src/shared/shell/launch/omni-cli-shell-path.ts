// Login profiles can rebuild PATH; re-add Omni's CLI first and Omni's own agent copies last.
export const OMNI_CLI_POSIX_PATH_RESTORE = `if [ -n "\${OMNI_CLI_BIN_DIR:-}" ]; then
  case "\${PATH:-}" in
    "$OMNI_CLI_BIN_DIR"|"$OMNI_CLI_BIN_DIR":*) ;;
    *) export PATH="$OMNI_CLI_BIN_DIR\${PATH:+:$PATH}" ;;
  esac
fi
if [ -n "\${OMNI_MANAGED_AGENT_PATH:-}" ]; then
  case ":\${PATH:-}:" in
    *":$OMNI_MANAGED_AGENT_PATH:"*) ;;
    *) export PATH="\${PATH:+$PATH:}$OMNI_MANAGED_AGENT_PATH" ;;
  esac
fi`
