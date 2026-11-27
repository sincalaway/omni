import {
  OMNID_BUILD_TARGET_FILENAME,
  OMNID_LAUNCHER_FILENAME,
  OMNID_SERVER_ENTRY_FILENAME,
  OMNID_NODE_RUNTIME_DIR_PREFIX,
  OMNID_NODE_RUNTIME_MARKER_FILENAME,
  OMNID_NODE_RUNTIME_POSIX_EXECUTABLE,
  OMNID_RUNTIMES_DIRNAME,
  omnidBunRuntimeFilename
} from '../../../shared/remote-runtime/omnid-distribution/omnid-artifacts'
import { assertPosixOmnidHost } from './omnid-remote-host-support'
import { quotePosixShell } from '../../../shared/shell/launch/shell-argument-quoting'
import { joinRemotePath, type RemoteHostPlatform } from '../../ssh/remote-host/ssh-remote-platform'

// Assign the long slot path once to reduce command size on the wire.
function assignOmnidSlot(directory: string): string {
  return `omnid_slot=${quotePosixShell(directory.replace(/\/+$/, ''))}; `
}

// Rollback must still accept legacy single-entry slots.
export function selectOmnidSlotEntryCommand(host: RemoteHostPlatform, directory: string): string {
  assertPosixOmnidHost(host)
  const server = `"$omnid_slot"/${quotePosixShell(OMNID_SERVER_ENTRY_FILENAME)}`
  const launcher = `"$omnid_slot"/${quotePosixShell(OMNID_LAUNCHER_FILENAME)}`
  return `${assignOmnidSlot(directory)}if [ -f ${server} ]; then omnid_entry=${server}; else omnid_entry=${launcher}; fi`
}

/** Set $omnid_runtime or exit 78; callers decide what an absent marker means. */
export function omnidNodeSlotRuntimeCommand(host: RemoteHostPlatform, directory: string): string {
  assertPosixOmnidHost(host)
  const nodeMarker = `"$omnid_slot"/${quotePosixShell(OMNID_NODE_RUNTIME_MARKER_FILENAME)}`
  const nodeRuntimePrefix = `"\${omnid_slot%/*}"/${quotePosixShell(
    `${OMNID_RUNTIMES_DIRNAME}/${OMNID_NODE_RUNTIME_DIR_PREFIX}`
  )}`
  const nodeExecutable = quotePosixShell(`/${OMNID_NODE_RUNTIME_POSIX_EXECUTABLE}`)
  return (
    `${assignOmnidSlot(directory)}omnid_node_sha=$(cat ${nodeMarker}) || exit 78; ` +
    // The digest becomes a path segment; reject non-SHA256 values.
    // Leading ( keeps the case pattern parseable inside command substitution.
    'case "$omnid_node_sha" in ("" | *[!0-9a-f]*) exit 78;; esac; ' +
    '[ "${#omnid_node_sha}" -eq 64 ] || exit 78; ' +
    `omnid_runtime=${nodeRuntimePrefix}"$omnid_node_sha"${nodeExecutable}; ` +
    '[ -x "$omnid_runtime" ] || exit 78; '
  )
}

/** Keeps address space small under RLIMIT_AS: undici's WASM memory otherwise reserves 4-9 GiB (#37538).
 * Caps any WASM memory in omnid at 64 MiB. Pinned Node only: older host Node rejects the flag. */
const OMNID_PINNED_NODE_FLAGS = '--disable-wasm-trap-handler --wasm-max-mem-pages=1024'

/** Also sets $omnid_runtime_flags. Legacy host Node fallback must never hide an incomplete Node or Bun slot. */
export function selectOmnidSlotRuntimeCommand(
  host: RemoteHostPlatform,
  directory: string,
  legacyNodePath: string
): string {
  assertPosixOmnidHost(host)
  const nodeMarker = quotePosixShell(
    joinRemotePath(host, directory, OMNID_NODE_RUNTIME_MARKER_FILENAME)
  )
  const runtime = quotePosixShell(joinRemotePath(host, directory, omnidBunRuntimeFilename(host.os)))
  const target = quotePosixShell(joinRemotePath(host, directory, OMNID_BUILD_TARGET_FILENAME))
  return (
    // One compound command: launch chains it with && after cd.
    `if [ -e ${nodeMarker} ]; then ${omnidNodeSlotRuntimeCommand(host, directory)}` +
    `omnid_runtime_flags=${quotePosixShell(OMNID_PINNED_NODE_FLAGS)}; ` +
    `elif [ -e ${target} ] || [ -e ${runtime} ]; then ` +
    `[ -x ${runtime} ] || exit 78; omnid_runtime=${runtime}; omnid_runtime_flags=; ` +
    `else omnid_runtime=${quotePosixShell(legacyNodePath)}; omnid_runtime_flags=; fi`
  )
}
