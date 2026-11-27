// Typed OMP needs Omni's status extension explicitly; preserve PI_CODING_AGENT_DIR as the user's mutable auth/config/session home.

const OMP_SUBCOMMANDS = [
  '__complete',
  'acp',
  'agents',
  'auth-broker',
  'auth-gateway',
  'bench',
  'commit',
  'completions',
  'config',
  'dry-balance',
  'gallery',
  'grep',
  'grievances',
  'install',
  'join',
  'models',
  'plugin',
  'read',
  'say',
  'search',
  'setup',
  'shell',
  'ssh',
  'stats',
  'tiny-models',
  'token',
  'ttsr',
  'update',
  'usage',
  'worktree',
  'q',
  'wt'
] as const

export function getPosixOmpShellWrapper(): string {
  const subcommands = OMP_SUBCOMMANDS.map((value) => `'${value}'`).join('|')
  return `# Why: OMP does not auto-load Omni's managed status extension; wrap only
# interactive launch invocations so subcommands such as \`omp config\` keep
# their normal argv shape.
__omni_omp_should_skip_extension() {
  case "\${1:-}" in
    'help'|'--help'|'-h'|'--version'|'-v') return 0 ;;
    ${subcommands}) return 0 ;;
  esac
  return 1
}
__omni_omp_cwd_is_usable() {
  local __omni_physical_cwd
  [[ -x . ]] || return 1
  if [[ -n "\${PWD:-}" && -d "\${PWD:-}" ]]; then
    [[ "\${PWD}" -ef . ]]
  else
    # Why compare the path: shell builtins can print a cached path for a deleted cwd.
    __omni_physical_cwd="$(builtin pwd -P 2>/dev/null)" || return 1
    [[ -d "$__omni_physical_cwd" && "$__omni_physical_cwd" -ef . ]]
  fi
}
__omni_omp_invoke() {
  local __omni_use_extension="$1"
  shift
  if [[ $__omni_use_extension -eq 1 && -n "\${OMNI_OMP_STATUS_EXTENSION:-}" && -f "\${OMNI_OMP_STATUS_EXTENSION}" ]]; then
    if [[ "\${1:-}" == "launch" ]]; then
      shift
      command omp launch --extension "\${OMNI_OMP_STATUS_EXTENSION}" "$@"
    else
      command omp --extension "\${OMNI_OMP_STATUS_EXTENSION}" "$@"
    fi
  else
    command omp "$@"
  fi
}
__omni_omp() {
  local __omni_use_extension=1
  __omni_omp_should_skip_extension "\${1:-}" && __omni_use_extension=0
  if ! __omni_omp_cwd_is_usable; then
    local __omni_logical_cwd="\${PWD:-\${OMNI_WORKTREE_PATH:-\${OMNI_ROOT_PATH:-}}}"
    # Why: a restored shell can retain the deleted directory inode after its path is recreated.
    (
      if [[ -z "$__omni_logical_cwd" ]]; then
        printf 'Omni: OMP cannot start because no terminal working directory is available. Open a new terminal in an existing directory.\\n' >&2
        return 1
      fi
      if ! builtin cd -P -- "$__omni_logical_cwd" 2>/dev/null; then
        printf 'Omni: OMP cannot access the terminal working directory "%s". Open a new terminal in an existing directory.\\n' "$__omni_logical_cwd" >&2
        return 1
      fi
      __omni_omp_invoke "$__omni_use_extension" "$@"
    )
  else
    __omni_omp_invoke "$__omni_use_extension" "$@"
  fi
}
if [[ -n "\${OMNI_OMP_STATUS_EXTENSION:-}" ]]; then
  # Why the function reserved word: it suppresses alias expansion of the name, which
  # an \`alias omp\` otherwise rewrites at parse time, aborting the rest of the file.
  function omp { __omni_omp "$@"; }
fi
`
}

export function getPowerShellOmpShellWrapper(): string {
  const subcommands = OMP_SUBCOMMANDS.map((value) => `'${value}'`).join(', ')
  return `# Why: OMP does not auto-load Omni's managed status extension; wrap only
# interactive launch invocations so subcommands such as \`omp config\` keep
# their normal argv shape.
function Global:__OmniOmpShouldSkipExtension {
    param([string]$Name)
    $skip = @("help", "--help", "-h", "--version", "-v") + @(${subcommands})
    return $skip -contains $Name
}
if ($env:OMNI_OMP_STATUS_EXTENSION) {
    function Global:omp {
        $omniUseExtension = -not (__OmniOmpShouldSkipExtension -Name ([string]($args[0])))
        $omniStatus = 0
        $omniCommand = Get-Command omp -CommandType Application,ExternalScript -ErrorAction SilentlyContinue | Select-Object -First 1
        if (-not $omniCommand) {
            Write-Error "omp executable not found"
            $omniStatus = 127
        } elseif ($omniUseExtension -and $env:OMNI_OMP_STATUS_EXTENSION -and
            (Test-Path -LiteralPath $env:OMNI_OMP_STATUS_EXTENSION)) {
            if ($args.Count -gt 0 -and $args[0] -eq "launch") {
                $omniLaunchArgs = @($args | Select-Object -Skip 1)
                & $omniCommand.Source launch --extension $env:OMNI_OMP_STATUS_EXTENSION @omniLaunchArgs
            } else {
                & $omniCommand.Source --extension $env:OMNI_OMP_STATUS_EXTENSION @args
            }
            $omniStatus = $LASTEXITCODE
        } else {
            & $omniCommand.Source @args
            $omniStatus = $LASTEXITCODE
        }

        $global:LASTEXITCODE = $omniStatus
    }
}
`
}
