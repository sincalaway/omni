import {
  OMNI_IMAGE_PROTOCOL_ENV,
  OMNI_IMAGE_PROTOCOL_VALUE
} from '../../../terminal/images/terminal-image-protocol'
import {
  CLAUDE_HOOK_PLUGIN_DIR_ENV,
  CLAUDE_MANAGED_HOOK_COMMAND_PATTERN
} from '../../../agent-hook-listener/providers/claude/claude-hook-plugin'

/** Re-read account selection on every launch in Omni-routed panes with a real claude binary. Missing/empty pointer restores the user’s config; another pane override wins. Create account homes without a login silently and preserve Anthropic auth. Refuse nonabsolute pointers rather than run under the wrong account. */
export function getPosixClaudeShellFunction(): string {
  return `__omni_claude_binary="$(unalias claude 2>/dev/null || :; command -v claude 2>/dev/null || :)"
# Why typeset -f: a user's own claude function wins; command -v prints its bare name, which -x tests against the cwd.
if ! typeset -f claude >/dev/null 2>&1 && [[ -n "\${__omni_claude_binary:-}" && -x "\${__omni_claude_binary}" ]] &&
   [[ -n "\${OMNI_CLAUDE_PROFILE_POINTER:-}" || -n "\${${CLAUDE_HOOK_PLUGIN_DIR_ENV}:-}" || "\${${OMNI_IMAGE_PROTOCOL_ENV}:-}" == '${OMNI_IMAGE_PROTOCOL_VALUE}' ]]; then
  # Why: a config folder Omni never hooked gets Omni's hooks from its plugin; one already carrying them would post twice.
  function __omni_claude_hook_plugin {
    local __omni_plugin="\${${CLAUDE_HOOK_PLUGIN_DIR_ENV}:-}" __omni_sep=':'
    __omni_claude_plugins=
    [ -n "$1" ] && [ "$1" != "\${OMNI_CLAUDE_INJECTED_CONFIG_DIR:-}" ] && [ -n "$__omni_plugin" ] || return 0
    # Why: a Windows path means a Windows Claude, which splits this list on semicolons.
    case "$__omni_plugin" in [A-Za-z]:*) __omni_sep=';' ;; esac
    case "$__omni_sep\${CLAUDE_CODE_PLUGIN_DIRS:-}$__omni_sep" in *"$__omni_sep$__omni_plugin$__omni_sep"*) return 0 ;; esac
    [ -f "$__omni_plugin/hooks/hooks.json" ] || return 0
    ! grep -qsE '${CLAUDE_MANAGED_HOOK_COMMAND_PATTERN}' "$1/settings.json" || return 0
    __omni_claude_plugins="\${CLAUDE_CODE_PLUGIN_DIRS:+$CLAUDE_CODE_PLUGIN_DIRS$__omni_sep}$__omni_plugin"
  }
  function claude {
    local __omni_claude_home __omni_claude_pointer="\${OMNI_CLAUDE_PROFILE_POINTER:-}" __omni_claude_plugins
    if [[ "\${${OMNI_IMAGE_PROTOCOL_ENV}:-}" == '${OMNI_IMAGE_PROTOCOL_VALUE}' && -z "\${CLAUDE_CODE_FORCE_TERMINAL_IMAGES+x}" ]]; then
      local -x CLAUDE_CODE_FORCE_TERMINAL_IMAGES=1
    fi
    if [ -z "$__omni_claude_pointer" ]; then
      __omni_claude_hook_plugin "\${CLAUDE_CONFIG_DIR:-}"
      if [ -n "$__omni_claude_plugins" ]; then local -x CLAUDE_CODE_PLUGIN_DIRS="$__omni_claude_plugins"; fi
      command claude "$@"; return
    fi
    # Why: a WSL pane's pointer is relative to the guest home, which the host cannot know at spawn.
    case "$__omni_claude_pointer" in '~/'*) __omni_claude_pointer="\${HOME:-}/\${__omni_claude_pointer#??}" ;; esac
    __omni_claude_home="$(cat "$__omni_claude_pointer" 2>/dev/null || :)"
    if [ -n "\${CLAUDE_CONFIG_DIR:-}" ] && [ "$CLAUDE_CONFIG_DIR" != "\${OMNI_CLAUDE_INJECTED_CONFIG_DIR:-}" ] &&
      { [ -z "\${OMNI_CLAUDE_USER_CONFIG_DIR:-}" ] || [ "\${CLAUDE_CONFIG_DIR%/}" != "\${OMNI_CLAUDE_USER_CONFIG_DIR%/}" ]; }; then
      __omni_claude_hook_plugin "$CLAUDE_CONFIG_DIR"
      if [ -n "$__omni_claude_plugins" ]; then local -x CLAUDE_CODE_PLUGIN_DIRS="$__omni_claude_plugins"; fi
      command claude "$@"; return
    fi
    # Why exec: bash can keep the subshell leading Claude's foreground group; zsh exec runs functions, hence unset -f.
    # Why: Omni's value replaced the user's own at spawn, so System default restores theirs.
    if [ -z "$__omni_claude_home" ] && [ -n "\${CLAUDE_CONFIG_DIR:-}" ] && [ -n "\${OMNI_CLAUDE_USER_CONFIG_DIR:-}" ]; then
      __omni_claude_hook_plugin "$OMNI_CLAUDE_USER_CONFIG_DIR"
      ( unset OMNI_CLAUDE_INJECTED_CONFIG_DIR; export CLAUDE_CONFIG_DIR="$OMNI_CLAUDE_USER_CONFIG_DIR"
        [ -z "$__omni_claude_plugins" ] || export CLAUDE_CODE_PLUGIN_DIRS="$__omni_claude_plugins"; unset -f claude; exec claude "$@" ); return
    fi
    if [ -z "$__omni_claude_home" ]; then
      ( unset CLAUDE_CONFIG_DIR OMNI_CLAUDE_INJECTED_CONFIG_DIR; unset -f claude; exec claude "$@" ); return
    fi
    case "$__omni_claude_home" in /*|[A-Za-z]:*) ;; *) return 1 ;; esac
    # Why -m 700: matches the folder Omni's setup creates; a credentials folder stays private.
    [ -d "$__omni_claude_home" ] || mkdir -p -m 700 -- "$__omni_claude_home" 2>/dev/null
    ( export CLAUDE_CONFIG_DIR="$__omni_claude_home" OMNI_CLAUDE_INJECTED_CONFIG_DIR="$__omni_claude_home"; unset -f claude; exec claude "$@" )
  }
fi
unset __omni_claude_binary
`
}

/** Leading newline separates the preceding codex fragment, which has no trailing newline. */
export function getFishClaudeShellFunction(): string {
  return `
set -l __omni_claude_type (type -t claude 2>/dev/null)
if test "$__omni_claude_type" = file; and begin; test -n "$OMNI_CLAUDE_PROFILE_POINTER"; or test -n "$${CLAUDE_HOOK_PLUGIN_DIR_ENV}"; or test "$${OMNI_IMAGE_PROTOCOL_ENV}" = '${OMNI_IMAGE_PROTOCOL_VALUE}'; end
  # Why: a config folder Omni never hooked gets Omni's hooks from its plugin; one already carrying them would post twice.
  function __omni_claude_hook_plugin
    set -l plugin "$${CLAUDE_HOOK_PLUGIN_DIR_ENV}"
    test -n "$argv[1]"; and test "$argv[1]" != "$OMNI_CLAUDE_INJECTED_CONFIG_DIR"; and test -n "$plugin"; or return 0
    set -l sep ':'
    string match -qr '^[A-Za-z]:' -- "$plugin"; and set sep ';'
    contains -- "$plugin" (string split -- $sep "$CLAUDE_CODE_PLUGIN_DIRS"); and return 0
    test -f "$plugin/hooks/hooks.json"; or return 0
    test -f "$argv[1]/settings.json"; and string match -qr -- '${CLAUDE_MANAGED_HOOK_COMMAND_PATTERN}' < "$argv[1]/settings.json"; and return 0
    if test -n "$CLAUDE_CODE_PLUGIN_DIRS"; echo "$CLAUDE_CODE_PLUGIN_DIRS$sep$plugin"; else; echo "$plugin"; end
  end
  function claude
    test "$${OMNI_IMAGE_PROTOCOL_ENV}" = '${OMNI_IMAGE_PROTOCOL_VALUE}'; and not set -q CLAUDE_CODE_FORCE_TERMINAL_IMAGES; and set -lx CLAUDE_CODE_FORCE_TERMINAL_IMAGES 1
    if test -z "$OMNI_CLAUDE_PROFILE_POINTER"
      set -l plugins (__omni_claude_hook_plugin "$CLAUDE_CONFIG_DIR")
      test -n "$plugins"; and set -lx CLAUDE_CODE_PLUGIN_DIRS "$plugins"
      command claude $argv
      return $status
    end
    # Why: a WSL pane's pointer is relative to the guest home, which the host cannot know at spawn.
    set -l pointer (string replace -r '^~/' "$HOME/" -- "$OMNI_CLAUDE_PROFILE_POINTER")
    set -l profile (cat "$pointer" 2>/dev/null)
    set -l own (string trim -r -c / -- "$OMNI_CLAUDE_USER_CONFIG_DIR")
    set -l current (string trim -r -c / -- "$CLAUDE_CONFIG_DIR")
    if test -n "$CLAUDE_CONFIG_DIR"; and test "$CLAUDE_CONFIG_DIR" != "$OMNI_CLAUDE_INJECTED_CONFIG_DIR"; and begin; test -z "$own"; or test "$current" != "$own"; end
      set -l plugins (__omni_claude_hook_plugin "$CLAUDE_CONFIG_DIR")
      test -n "$plugins"; and set -lx CLAUDE_CODE_PLUGIN_DIRS "$plugins"
      command claude $argv
      return $status
    end
    if test -z "$profile"; and test -n "$CLAUDE_CONFIG_DIR"; and test -n "$OMNI_CLAUDE_USER_CONFIG_DIR"
      set -l plugins (__omni_claude_hook_plugin "$OMNI_CLAUDE_USER_CONFIG_DIR")
      test -n "$plugins"; and set -lx CLAUDE_CODE_PLUGIN_DIRS "$plugins"
      env -u OMNI_CLAUDE_INJECTED_CONFIG_DIR CLAUDE_CONFIG_DIR="$OMNI_CLAUDE_USER_CONFIG_DIR" claude $argv
      return $status
    end
    if test -z "$profile"
      env -u CLAUDE_CONFIG_DIR -u OMNI_CLAUDE_INJECTED_CONFIG_DIR claude $argv
      return $status
    end
    if not string match -qr '^(/|[A-Za-z]:)' -- "$profile"
      return 1
    end
    test -d "$profile"; or mkdir -p -m 700 -- "$profile" 2>/dev/null
    env CLAUDE_CONFIG_DIR="$profile" OMNI_CLAUDE_INJECTED_CONFIG_DIR="$profile" claude $argv
  end
end
set -e __omni_claude_type
`
}

export function getPowerShellClaudeShellFunction(): string {
  return `$omniClaudeCommand = Get-Command claude -ErrorAction SilentlyContinue | Select-Object -First 1
if (($env:OMNI_CLAUDE_PROFILE_POINTER -or $env:${CLAUDE_HOOK_PLUGIN_DIR_ENV} -or $env:${OMNI_IMAGE_PROTOCOL_ENV} -ceq '${OMNI_IMAGE_PROTOCOL_VALUE}') -and $omniClaudeCommand -and
    $omniClaudeCommand.CommandType -in @("Application", "ExternalScript")) {
function Global:claude {
    $names = @('CLAUDE_CONFIG_DIR', 'OMNI_CLAUDE_INJECTED_CONFIG_DIR', 'CLAUDE_CODE_FORCE_TERMINAL_IMAGES', 'CLAUDE_CODE_PLUGIN_DIRS')
    $saved = @{}
    foreach ($name in $names) { $saved[$name] = [Environment]::GetEnvironmentVariable($name, 'Process') }
    try {
        if ($env:${OMNI_IMAGE_PROTOCOL_ENV} -ceq '${OMNI_IMAGE_PROTOCOL_VALUE}' -and -not (Test-Path Env:CLAUDE_CODE_FORCE_TERMINAL_IMAGES)) {
            $env:CLAUDE_CODE_FORCE_TERMINAL_IMAGES = '1'
        }
        $omniClaudeHome = ''
        if ($env:OMNI_CLAUDE_PROFILE_POINTER -and (Test-Path -LiteralPath $env:OMNI_CLAUDE_PROFILE_POINTER -PathType Leaf)) {
            $omniClaudeHome = [IO.File]::ReadAllText($env:OMNI_CLAUDE_PROFILE_POINTER).TrimEnd()
        }
        # Why the separator swap: Windows names one folder with either separator.
        $own = ("$env:OMNI_CLAUDE_USER_CONFIG_DIR" -replace '/', '\\').TrimEnd('\\')
        if (-not $env:OMNI_CLAUDE_PROFILE_POINTER -or (
            $env:CLAUDE_CONFIG_DIR -and $env:CLAUDE_CONFIG_DIR -ne $env:OMNI_CLAUDE_INJECTED_CONFIG_DIR -and
            (-not $own -or ("$env:CLAUDE_CONFIG_DIR" -replace '/', '\\').TrimEnd('\\') -ne $own))) {
            # A value set in this pane, other than the user's own, wins.
        } elseif (-not $omniClaudeHome) {
            Remove-Item Env:OMNI_CLAUDE_INJECTED_CONFIG_DIR -ErrorAction SilentlyContinue
            if ($env:CLAUDE_CONFIG_DIR -and $env:OMNI_CLAUDE_USER_CONFIG_DIR) { $env:CLAUDE_CONFIG_DIR = $env:OMNI_CLAUDE_USER_CONFIG_DIR }
            else { Remove-Item Env:CLAUDE_CONFIG_DIR -ErrorAction SilentlyContinue }
        } elseif (-not [IO.Path]::IsPathRooted($omniClaudeHome)) {
            $global:LASTEXITCODE = 1
            return
        } else {
            if (-not [IO.Directory]::Exists($omniClaudeHome)) { $null = New-Item -ItemType Directory -Path $omniClaudeHome -Force -ErrorAction SilentlyContinue }
            $env:CLAUDE_CONFIG_DIR = $omniClaudeHome
            $env:OMNI_CLAUDE_INJECTED_CONFIG_DIR = $omniClaudeHome
        }
        # Why: a config folder Omni never hooked gets Omni's hooks from its plugin; one already carrying them would post twice.
        $omniPlugin = $env:${CLAUDE_HOOK_PLUGIN_DIR_ENV}
        $omniConfig = $env:CLAUDE_CONFIG_DIR
        $sep = [IO.Path]::PathSeparator
        $plugins = @("$env:CLAUDE_CODE_PLUGIN_DIRS".Split($sep) | Where-Object { $_ })
        if ($omniPlugin -and $omniConfig -and $omniConfig -ne $env:OMNI_CLAUDE_INJECTED_CONFIG_DIR -and $plugins -notcontains $omniPlugin -and
            (Test-Path -LiteralPath (Join-Path $omniPlugin 'hooks/hooks.json') -PathType Leaf) -and
            -not (Select-String -Quiet -Pattern '${CLAUDE_MANAGED_HOOK_COMMAND_PATTERN}' -LiteralPath (Join-Path $omniConfig 'settings.json') -ErrorAction SilentlyContinue)) {
            $env:CLAUDE_CODE_PLUGIN_DIRS = (@($plugins) + $omniPlugin) -join $sep
        }
        $binary = Get-Command claude -CommandType Application,ExternalScript -ErrorAction Stop | Select-Object -First 1
        $claudeArgs = @(__OmniEscapeNativeArgs $binary.Source $args)
        if ($MyInvocation.ExpectingInput) { $input | & $binary.Source @claudeArgs } else { & $binary.Source @claudeArgs }
        $global:LASTEXITCODE = $LASTEXITCODE
    } catch { $global:LASTEXITCODE = 1; Write-Error $_ -ErrorAction Continue }
    finally {
        # Why Remove-Item: on .NET 9+ a $null value (passed as "") creates the variable empty instead of deleting it.
        foreach ($name in $names) {
            if ($null -eq $saved[$name]) { Remove-Item -LiteralPath "Env:$name" -ErrorAction SilentlyContinue }
            else { [Environment]::SetEnvironmentVariable($name, $saved[$name], 'Process') }
        }
    }
}
}
Remove-Variable omniClaudeCommand -ErrorAction SilentlyContinue
`
}
