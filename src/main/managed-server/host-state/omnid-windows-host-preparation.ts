// Stage pinned Node and a content-addressed host script so Windows operations share verified bytes without replacing running clients' code.
import { join } from 'node:path'
import { getAppEnvironment } from '../../../shared/app-lifecycle/app-environment'
import type { NodeRuntimeTarget } from '../../../shared/node-runtime/node-runtime-pin'
import { ensureRemoteOmnidNodeRuntime } from '../install/omnid-remote-node-runtime'
import {
  installOmnidWindowsHostScript,
  omnidRemoteBaseDir
} from '../install/omnid-remote-windows-node'
import { materializeNodeRuntimeArchive } from '../../node-runtime/pinned-runtime-materializer'
import type { OmnidHostTransport } from '../install/omnid-host-transport'
import { joinRemotePath, type RemoteHostPlatform } from '../../ssh/remote-host/ssh-remote-platform'

export async function prepareWindowsOmnidHost(options: {
  conn: OmnidHostTransport
  host: RemoteHostPlatform
  remoteHome: string
  serverTarget: NodeRuntimeTarget
  signal?: AbortSignal
}): Promise<void> {
  const baseDir = omnidRemoteBaseDir(options.host, options.remoteHome)
  await ensureRemoteOmnidNodeRuntime({
    conn: options.conn,
    host: options.host,
    // The runtime store is a sibling of slots; only this synthetic slot's parent is used.
    slotDir: joinRemotePath(options.host, baseDir, 'omnid-host'),
    target: options.serverTarget,
    archivePath: () =>
      materializeNodeRuntimeArchive(
        options.serverTarget,
        join(getAppEnvironment().getPath('userData'), 'omnid-artifacts'),
        { signal: options.signal }
      ),
    signal: options.signal
  })
  await installOmnidWindowsHostScript(options, baseDir)
}
