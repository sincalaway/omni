import { startOmnid } from '../host-runtime/omnid-entry'
import process from 'node:process'
import { resolveOmnidInstallRoot } from '../host-runtime/omnid-app-paths'
import { OMNID_USAGE, parseArgs } from './omnid-command-arguments'
import {
  installOmnidShutdownSignals,
  type OmnidShutdownTrigger
} from '../host-lifecycle/omnid-lifecycle'
import { installOmnidProcessErrorGuards } from '../host-lifecycle/omnid-process-error-guards'
import { installOmnidStopRequestListeners } from '../host-lifecycle/managed-stop/omnid-stop-request-listener'
import { prepareOmnidManagedStop } from '../host-lifecycle/managed-stop/omnid-managed-stop-admission'
import { bindOmnidIdleShutdown } from '../host-lifecycle/idle-exit/omnid-managed-idle-exit-host'

export async function main(argv: string[] = process.argv.slice(2)): Promise<void> {
  const options = parseArgs(argv)
  if (options.help) {
    console.log(OMNID_USAGE)
    return
  }
  let shutdownTrigger: OmnidShutdownTrigger | null = null
  // Fire-and-forget startup work can reject before its first await completes.
  installOmnidProcessErrorGuards(() => shutdownTrigger)
  const startup = startOmnid(options)
  const requestShutdown = installOmnidShutdownSignals(async () => (await startup).stop())
  shutdownTrigger = requestShutdown
  const handle = await startup
  // Stop requests must name the runtime/instance established by startup.
  installOmnidStopRequestListeners(() => requestShutdown('stop request'), {
    installRoot: resolveOmnidInstallRoot(),
    managedStop: handle.managedStop,
    beforeManagedStop: prepareOmnidManagedStop
  })
  bindOmnidIdleShutdown(requestShutdown)
}
