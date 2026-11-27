import { OMNID_LAUNCHER_FILENAME } from '../../../shared/remote-runtime/omnid-distribution/omnid-artifacts'
import { quotePosixShell } from '../../../shared/shell/launch/shell-argument-quoting'
import { execOmnidRemote, type OmnidRemoteExecTarget } from './omnid-remote-runtime-control'
import { omnidWindowsSlotOpCommand } from './omnid-remote-windows-node'
import { OMNID_BUILD_HASH_MARKER as BUILD_HASH_MARKER } from '../host-state/omnid-windows-host-script'
import {
  isWindowsRemoteHost,
  joinRemotePath,
  type RemoteHostPlatform
} from '../../ssh/remote-host/ssh-remote-platform'

export async function readRemoteOmnidBuildHash(
  target: OmnidRemoteExecTarget,
  remoteInstallDir: string
): Promise<string> {
  const output = await execOmnidRemote(
    target,
    remoteOmnidBuildHashCommand(target.host, remoteInstallDir)
  )
  const match = output.match(new RegExp(`${BUILD_HASH_MARKER}\\s+([a-fA-F0-9]{16})`, 'u'))
  if (!match?.[1]) {
    throw new Error('Could not verify the installed omnid build hash.')
  }
  return match[1].toLowerCase()
}

export function remoteOmnidBuildHashCommand(
  host: RemoteHostPlatform,
  remoteInstallDir: string
): string {
  if (isWindowsRemoteHost(host)) {
    return omnidWindowsSlotOpCommand(host, remoteInstallDir, 'build-hash', [
      joinRemotePath(host, remoteInstallDir, OMNID_LAUNCHER_FILENAME)
    ])
  }
  const path = quotePosixShell(joinRemotePath(host, remoteInstallDir, OMNID_LAUNCHER_FILENAME))
  // GNU/BusyBox provide sha256sum, macOS shasum; both print the digest first.
  return [
    `[ -f ${path} ] && [ -r ${path} ] || exit 1;`,
    `omni_hash=$(if command -v sha256sum >/dev/null 2>&1; then sha256sum ${path} | awk '{print $1}';`,
    `elif command -v shasum >/dev/null 2>&1; then shasum -a 256 ${path} | awk '{print $1}'; fi);`,
    `case "$omni_hash" in [0-9a-fA-F][0-9a-fA-F]*) printf '%s %.16s\\n' ${quotePosixShell(BUILD_HASH_MARKER)} "$omni_hash";; esac`
  ].join(' ')
}
