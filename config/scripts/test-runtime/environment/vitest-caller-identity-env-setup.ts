// Clear the launching terminal’s inherited Omni identity so test branches depend on fixture env, not which agent launched runner.
// Clear the launching terminal's identity too: macOS /etc/zshrc and /etc/bashrc source /etc/{zsh,bash}rc_$TERM_PROGRAM.
for (const name of [
  'OMNI_AGENT_SESSION_ID',
  'OMNI_STRUCTURED_SESSION',
  'OMNI_WORKTREE_ID',
  'OMNI_WORKSPACE_ID',
  'OMNI_RUNTIME_SOURCE_ID',
  'OMNI_RUNTIME_SOURCE_INCARNATION',
  'OMNI_RUNTIME_SOURCE_PROFILE_PATH',
  'TERM_PROGRAM',
  'TERM_PROGRAM_VERSION',
  'TERM_SESSION_ID'
]) {
  delete process.env[name]
}
