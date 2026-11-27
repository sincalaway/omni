import type { OmnidManagedStopRequest } from '../../../../shared/remote-runtime/omnid-lifecycle/omnid-stop-request'
import { persistOmnidDaemonRetirementRecord } from './omnid-completed-stop-receipt'
import type { OmnidDaemonRetirement } from '../../daemon/omnid-daemon-retirement'
import { stopOmnidAutomationScheduler } from '../../host-runtime/omnid-automations'
import { holdOmnidTerminalAdmissionUntilExit } from './omnid-stop-terminal-admission'

// Keep daemon imports lazy so entry loading cannot initialize native code.
async function retireLazily(): Promise<OmnidDaemonRetirement> {
  const { retireOmnidDaemonIfIdle } = await import('../../daemon/omnid-daemon-retirement')
  return retireOmnidDaemonIfIdle()
}

/** Record managed-stop outcomes without vetoing the stop. */
export async function prepareOmnidManagedStop(
  request: OmnidManagedStopRequest,
  retire: () => Promise<OmnidDaemonRetirement> = retireLazily,
  stopAutomations: () => void = stopOmnidAutomationScheduler,
  holdTerminalAdmission: () => void = holdOmnidTerminalAdmissionUntilExit
): Promise<void> {
  // Fence spawns before potentially slow daemon retirement.
  holdTerminalAdmission()
  // Stop dispatch before census so new runs cannot race shutdown.
  stopAutomations()
  if (!request.retireIdleDaemon) {
    return
  }
  const outcome = await retire().catch((error: unknown): OmnidDaemonRetirement => ({
    retirement: 'unverifiable',
    liveSessions: null,
    reason: `Retirement failed: ${error instanceof Error ? error.message : String(error)}`
  }))
  try {
    persistOmnidDaemonRetirementRecord(request, outcome)
  } catch (error) {
    // Missing retirement records remain unverifiable to the completion reader.
    console.error('[omnid] could not record daemon retirement:', error)
  }
}
