import { quotePosixShell } from '../../../shared/shell/launch/shell-argument-quoting'
import type { RemoveLocalWorktreeMarkerOptions } from './local-worktree-filesystem'

const PARSE_OMNI_GITDIR_LINE = [
  'omni_line=$(LC_ALL=C head -n 1 ./.git)',
  'omni_line="${omni_line%"${omni_line##*[![:space:]]}"}"',
  'case "$omni_line" in [Gg][Ii][Tt][Dd][Ii][Rr]:*) omni_gitdir=${omni_line#*:}; omni_gitdir="${omni_gitdir#"${omni_gitdir%%[![:space:]]*}"}" ;; *) omni_gitdir="" ;; esac'
].join(' && ')

const VERIFY_MARKER_BATCH_AND_RM = quotePosixShell(
  [
    'omni_t=$1; omni_rm=$2; omni_mid=$3; omni_sgd=$4; shift 4;',
    '[ "$(LC_ALL=C stat -c \'%F#%d:%i\' -- "$omni_t" 2>/dev/null)" = "$omni_rm" ] || exit 4;',
    '[ "$(LC_ALL=C stat -c \'%F#%d:%i\' -- . 2>/dev/null)" = "$omni_rm" ] || exit 4;',
    "if omni_m=$(LC_ALL=C stat -c '%F#%d:%i' -- ./.git 2>&1); then",
    "case \"$omni_m\" in 'regular file#'*|'regular empty file#'*) ;; *) exit 4 ;; esac;",
    '[ "${omni_m#*#}" = "$omni_mid" ] || exit 4;',
    'omni_line=$(LC_ALL=C head -n 1 ./.git) || exit 4;',
    'omni_line="${omni_line%"${omni_line##*[![:space:]]}"}";',
    'case "$omni_line" in [Gg][Ii][Tt][Dd][Ii][Rr]:*) omni_gd=${omni_line#*:}; omni_gd="${omni_gd#"${omni_gd%%[![:space:]]*}"}" ;; *) omni_gd="" ;; esac;',
    '[ "$omni_gd" = "$omni_sgd" ] || exit 4;',
    'LC_ALL=C exec rm -rf -- "$@";',
    "else case \"$omni_m\" in *': No such file or directory'|*': Not a directory') exit 0 ;; *) printf '%s\\n' \"$omni_m\" >&2; exit 1 ;; esac; fi"
  ].join(' ')
)

const VERIFY_MARKERLESS_BATCH_AND_RM = quotePosixShell(
  [
    'omni_t=$1; omni_rm=$2; shift 2;',
    '[ "$(LC_ALL=C stat -c \'%F#%d:%i\' -- "$omni_t" 2>/dev/null)" = "$omni_rm" ] || exit 4;',
    '[ "$(LC_ALL=C stat -c \'%F#%d:%i\' -- . 2>/dev/null)" = "$omni_rm" ] || exit 4;',
    "if LC_ALL=C stat -c '%F' -- ./.git >/dev/null 2>&1; then exit 4; fi;",
    'LC_ALL=C exec rm -rf -- "$@"'
  ].join(' ')
)

// Pin the sweep to a subshell cwd verified against omni_root_meta, re-verify before each rm batch, and exit the subshell before rmdir (#16463).
export function buildWslMarkerLastScript(
  target: string,
  {
    expectedMarker,
    forbidAnyMarker = false,
    expectedRoot,
    requireMarker = false
  }: RemoveLocalWorktreeMarkerOptions
): string {
  const expectedClause = forbidAnyMarker
    ? ' || true'
    : expectedMarker !== undefined
      ? ` || [ "$omni_gitdir#$omni_marker_ino" != ${quotePosixShell(expectedMarker)} ]`
      : ''
  const expectedRootClause =
    expectedRoot !== undefined
      ? `if [ "\${omni_root_meta#*#}" != ${quotePosixShell(expectedRoot)} ]; then exit 4; fi;`
      : ''
  const markerlessBranch = requireMarker
    ? "if LC_ALL=C stat -c '%F' -- ./.git >/dev/null 2>&1; then exit 4; fi;"
    : [
        "if LC_ALL=C stat -c '%F' -- ./.git >/dev/null 2>&1; then exit 4; fi &&",
        `omni_find_status=0; LC_ALL=C find -P . -mindepth 1 -maxdepth 1 ! -name .git -exec sh -c ${VERIFY_MARKERLESS_BATCH_AND_RM} sh "$omni_target" "$omni_root_meta" {} + || omni_find_status=$?;`,
        'omni_cur_root=$(LC_ALL=C stat -c \'%F#%d:%i\' -- "$omni_target") || exit $? &&',
        'case "$omni_cur_root" in \'directory#\'*) ;; *) echo "Refusing to delete non-directory worktree path" >&2; exit 3 ;; esac &&',
        'if [ "$omni_cur_root" != "$omni_root_meta" ]; then exit 4; fi &&',
        "if omni_after=$(LC_ALL=C stat -c '%F' -- ./.git 2>&1); then exit 4;",
        'else case "$omni_after" in *\': No such file or directory\'|*\': Not a directory\') if [ "$omni_find_status" -ne 0 ]; then exit "$omni_find_status"; fi ;; *) printf \'%s\\n\' "$omni_after" >&2; exit 1 ;; esac; fi;'
      ].join(' ')
  return [
    `omni_target=${target};`,
    'omni_root_meta=$(LC_ALL=C stat -c \'%F#%d:%i\' -- "$omni_target") || exit $?;',
    'case "$omni_root_meta" in \'directory#\'*) ;; *) echo "Refusing to delete non-directory worktree path" >&2; exit 3 ;; esac;',
    expectedRootClause,
    '( cd -P -- "$omni_target" || exit $?;',
    "omni_pwd_meta=$(LC_ALL=C stat -c '%F#%d:%i' -- .) || exit $?;",
    'if [ "$omni_pwd_meta" != "$omni_root_meta" ]; then exit 4; fi;',
    "if omni_meta=$(LC_ALL=C stat -c '%F#%d:%i#%i' -- ./.git 2>&1); then omni_has_git=1;",
    "else case \"$omni_meta\" in *': No such file or directory'|*': Not a directory') omni_has_git=0 ;; *) printf '%s\\n' \"$omni_meta\" >&2; exit 1 ;; esac; fi;",
    'if [ "$omni_has_git" = 1 ]; then',
    "case \"$omni_meta\" in 'regular file#'*|'regular empty file#'*) ;; *) exit 4 ;; esac &&",
    'omni_rest=${omni_meta#*#} && omni_marker_id=${omni_rest%#*} && omni_marker_ino=${omni_rest#*#} &&',
    `${PARSE_OMNI_GITDIR_LINE} &&`,
    `if [ -z "$omni_gitdir" ]${expectedClause}; then exit 4; fi &&`,
    'omni_saved_gitdir=$omni_gitdir &&',
    `omni_find_status=0; if [ -n "$(LC_ALL=C find -P . -mindepth 1 -maxdepth 1 -name .git -print)" ]; then LC_ALL=C find -P . -mindepth 1 -maxdepth 1 ! -name .git -exec sh -c ${VERIFY_MARKER_BATCH_AND_RM} sh "$omni_target" "$omni_root_meta" "$omni_marker_id" "$omni_saved_gitdir" {} + || omni_find_status=$?; else LC_ALL=C find -P . -mindepth 1 -maxdepth 1 \\( ! -iname .git -o ! -samefile ./.git \\) -exec sh -c ${VERIFY_MARKER_BATCH_AND_RM} sh "$omni_target" "$omni_root_meta" "$omni_marker_id" "$omni_saved_gitdir" {} + || omni_find_status=$?; fi;`,
    'omni_cur_root=$(LC_ALL=C stat -c \'%F#%d:%i\' -- "$omni_target") || exit $? &&',
    'case "$omni_cur_root" in \'directory#\'*) ;; *) echo "Refusing to delete non-directory worktree path" >&2; exit 3 ;; esac &&',
    'if [ "$omni_cur_root" != "$omni_root_meta" ]; then exit 4; fi &&',
    "if omni_after=$(LC_ALL=C stat -c '%F#%d:%i' -- ./.git 2>&1); then",
    "case \"$omni_after\" in 'regular file#'*|'regular empty file#'*) ;; *) exit 4 ;; esac &&",
    'if [ "${omni_after#*#}" != "$omni_marker_id" ]; then exit 4; fi &&',
    `${PARSE_OMNI_GITDIR_LINE} &&`,
    'if [ "$omni_gitdir" != "$omni_saved_gitdir" ]; then exit 4; fi &&',
    'if [ "$omni_find_status" -ne 0 ]; then exit "$omni_find_status"; fi &&',
    'LC_ALL=C rm -f -- ./.git;',
    'else case "$omni_after" in *\': No such file or directory\'|*\': Not a directory\') if [ "$omni_find_status" -ne 0 ]; then exit "$omni_find_status"; fi ;; *) printf \'%s\\n\' "$omni_after" >&2; exit 1 ;; esac; fi;',
    'else',
    markerlessBranch,
    'fi ) || exit $?;',
    'omni_cur_root=$(LC_ALL=C stat -c \'%F#%d:%i\' -- "$omni_target") || exit $?;',
    'case "$omni_cur_root" in \'directory#\'*) ;; *) echo "Refusing to delete non-directory worktree path" >&2; exit 3 ;; esac;',
    'if [ "$omni_cur_root" != "$omni_root_meta" ]; then exit 4; fi;',
    'if ! LC_ALL=C rmdir -- "$omni_target"; then',
    'if LC_ALL=C stat -c \'%F\' -- "$omni_target/.git" >/dev/null 2>&1; then exit 4; fi;',
    `if [ -n "$(LC_ALL=C ls -A -- "$omni_target" 2>/dev/null)" ]; then exit ${requireMarker ? '4' : '5'}; fi;`,
    'exit 1;',
    'fi'
  ]
    .filter(Boolean)
    .join(' ')
}
