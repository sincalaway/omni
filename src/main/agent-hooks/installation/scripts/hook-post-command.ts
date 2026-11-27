import type { AgentHookSource } from '../../../../shared/agent-hook-listener/transport/agent-hook-relay'
import { OMNI_HOOK_RAW_JSON_TRANSPORT } from '../../../../shared/agent-hook-listener/configuration/agent-hook-types'
import { AGENT_HOOK_METADATA_CACHE_DIR } from '../../../../shared/agent-hook-listener/transport/agent-hook-spool'

// Older curl needs C numeric parsing; keep the parent script's UTF-8 locale unchanged.
export function posixCurlCommand(curlCommand = 'curl'): string {
  return `LC_ALL= LC_NUMERIC=C ${curlCommand}`
}

const PACK_HOOK_METADATA = `printf '%s\\037%s\\037%s\\037%s\\037%s\\037%s' "$OMNI_PANE_KEY" "$OMNI_TAB_ID" "$OMNI_AGENT_LAUNCH_TOKEN" "$OMNI_WORKTREE_ID" "$OMNI_AGENT_HOOK_ENV" "$OMNI_AGENT_HOOK_VERSION" | base64 | tr -d '\\n'`

/** Defines `omni_hook_pack_metadata`, which reuses a pane's packed header while every input matches. */
export function buildPosixHookMetadataCacheLines(): string[] {
  return [
    'omni_hook_pack_metadata() {',
    // Length prefixes keep different inputs from forming the same key.
    '  omni_hook_meta_key="${#OMNI_PANE_KEY}:$OMNI_PANE_KEY ${#OMNI_TAB_ID}:$OMNI_TAB_ID ${#OMNI_AGENT_LAUNCH_TOKEN}:$OMNI_AGENT_LAUNCH_TOKEN ${#OMNI_WORKTREE_ID}:$OMNI_WORKTREE_ID ${#OMNI_AGENT_HOOK_ENV}:$OMNI_AGENT_HOOK_ENV ${#OMNI_AGENT_HOOK_VERSION}:$OMNI_AGENT_HOOK_VERSION"',
    '  omni_hook_meta_file=',
    // A stale variable must not create state for an absent Omni installation.
    '  if [ -r "${OMNI_AGENT_HOOK_ENDPOINT:-}" ]; then',
    '    omni_hook_meta_id=$OMNI_PANE_KEY',
    // Name it like the spool file, which may sit on a Windows drive under WSL.
    '    while :; do case "$omni_hook_meta_id" in *[/:]*) omni_hook_meta_id="${omni_hook_meta_id%%[/:]*}_${omni_hook_meta_id#*[/:]}" ;; *) break ;; esac; done',
    `    omni_hook_meta_file="\${OMNI_AGENT_HOOK_ENDPOINT%/*}/${AGENT_HOOK_METADATA_CACHE_DIR}/pane-$omni_hook_meta_id"`,
    '    omni_hook_meta_line=',
    '    IFS= read -r omni_hook_meta_line 2>/dev/null < "$omni_hook_meta_file"',
    '    omni_hook_metadata=${omni_hook_meta_line%% *}',
    '    [ -z "$omni_hook_metadata" ] || [ "${omni_hook_meta_line#* }" != "$omni_hook_meta_key" ] || return 0',
    '  fi',
    `  omni_hook_metadata=$(${PACK_HOOK_METADATA}) && [ -n "$omni_hook_metadata" ] || return 1`,
    '  [ -n "$omni_hook_meta_file" ] || return 0',
    '  [ -d "${omni_hook_meta_file%/*}" ] || mkdir -m 700 "${omni_hook_meta_file%/*}" 2>/dev/null || return 0',
    // Rename so a concurrent event never reads half a line.
    `  printf '%s %s\\n' "$omni_hook_metadata" "$omni_hook_meta_key" 2>/dev/null > "$omni_hook_meta_file.$$" && mv -f "$omni_hook_meta_file.$$" "$omni_hook_meta_file" 2>/dev/null`,
    '  return 0',
    '}'
  ]
}

type PosixAgentHookPostOptions = {
  curlCommand?: string
  indent?: string
  decisionHeaderVar?: string
  /** Take the header from `buildPosixHookMetadataCacheLines` instead of packing it every event. */
  cachedMetadata?: boolean
}

export function buildPosixAgentHookPostCommand(
  source: AgentHookSource,
  options: PosixAgentHookPostOptions = {}
): string[] {
  const curlCommand = posixCurlCommand(options.curlCommand ?? 'curl')
  const indent = options.indent ?? '  '
  // Only Claude's and Codex's scripts capture this; the host checks the attachment before trusting it.
  const tmux = source === 'claude' || source === 'codex'
  // Names the decision format the script prints; absent, Omni never waits on plugins.
  const decision = options.decisionHeaderVar
    ? [`  ${indent}-H "X-Omni-Hook-Decision: \${${options.decisionHeaderVar}:-}" \\`]
    : []
  const url = `"http://127.0.0.1:\${OMNI_AGENT_HOOK_PORT}/hook/${source}"`
  const packMetadata = options.cachedMetadata
    ? ['  omni_hook_pack_metadata && \\']
    : [
        `  omni_hook_metadata=$(${PACK_HOOK_METADATA}) && \\`,
        '  [ -n "$omni_hook_metadata" ] && \\'
      ]
  return [
    `if [ "\${OMNI_AGENT_HOOK_TRANSPORT:-}" = "${OMNI_HOOK_RAW_JSON_TRANSPORT}" ] && command -v base64 >/dev/null 2>&1 && command -v tr >/dev/null 2>&1; then`,
    ...packMetadata,
    `  printf '%s' "$payload" | ${curlCommand} -sS -X POST ${url} \\`,
    `  ${indent}--connect-timeout "\${connect_timeout:-0.5}" --max-time "\${max_time:-1.5}" \\`,
    `  ${indent}--noproxy "127.0.0.1" \\`,
    `  ${indent}-H "Content-Type: application/json" \\`,
    `  ${indent}-H "X-Omni-Agent-Hook-Token: \${OMNI_AGENT_HOOK_TOKEN}" \\`,
    `  ${indent}-H "X-Omni-Agent-Hook-Meta-Encoding: base64" \\`,
    `  ${indent}-H "X-Omni-Agent-Hook-Meta: \${omni_hook_metadata}" \\`,
    `  ${indent}-H "X-Omni-Agent-Process: \${omni_agent_process:-}" \\`,
    ...(tmux ? [`  ${indent}-H "X-Omni-Tmux-Pane: \${omni_tmux_pane:-}" \\`] : []),
    ...decision,
    `  ${indent}--data-binary @-`,
    'else',
    `  printf '%s' "$payload" | ${curlCommand} -sS -X POST ${url} \\`,
    `  ${indent}--connect-timeout "\${connect_timeout:-0.5}" --max-time "\${max_time:-1.5}" \\`,
    `  ${indent}--noproxy "127.0.0.1" \\`,
    `  ${indent}-H "Content-Type: application/x-www-form-urlencoded" \\`,
    `  ${indent}-H "X-Omni-Agent-Hook-Token: \${OMNI_AGENT_HOOK_TOKEN}" \\`,
    ...decision,
    `  ${indent}--data-urlencode "paneKey=\${OMNI_PANE_KEY}" \\`,
    `  ${indent}--data-urlencode "tabId=\${OMNI_TAB_ID}" \\`,
    `  ${indent}--data-urlencode "launchToken=\${OMNI_AGENT_LAUNCH_TOKEN}" \\`,
    `  ${indent}--data-urlencode "worktreeId=\${OMNI_WORKTREE_ID}" \\`,
    `  ${indent}--data-urlencode "env=\${OMNI_AGENT_HOOK_ENV}" \\`,
    `  ${indent}--data-urlencode "version=\${OMNI_AGENT_HOOK_VERSION}" \\`,
    `  ${indent}--data-urlencode "agentProcess=\${omni_agent_process:-}" \\`,
    ...(tmux ? [`  ${indent}--data-urlencode "tmuxPane=\${omni_tmux_pane:-}" \\`] : []),
    `  ${indent}--data-urlencode "payload@-"`,
    'fi'
  ]
}
