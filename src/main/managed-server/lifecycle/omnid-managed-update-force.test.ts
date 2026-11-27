import { describe, expect, it } from 'vitest'
import type { OmnidTerminalCensus } from '../../../shared/remote-runtime/omnid-lifecycle/omnid-terminal-census'
import { emptyOmnidActivationRecord } from '../activation/omnid-activation-record'
import { CURRENT_OMNID_DAEMON_PROTOCOL } from '../activation/omnid-daemon-protocol-crossing'
import { planOmnidUpdate } from '../activation/omnid-update-plan'
import { managedOmnidUpdateForce } from './omnid-managed-update-decision'

// What a released omnid answers when its daemon never started: no session or in-process count.
const OLDER_SERVER_UNCOUNTED: OmnidTerminalCensus = {
  liveSessions: null,
  startedSinceActivation: null,
  daemonProtocolVersion: null,
  answered: true
}

function planWith(force: ReturnType<typeof managedOmnidUpdateForce>) {
  return planOmnidUpdate({
    record: { ...emptyOmnidActivationRecord(), active: 'v1' },
    candidateVersion: 'v2',
    census: OLDER_SERVER_UNCOUNTED,
    candidateDaemonProtocol: CURRENT_OMNID_DAEMON_PROTOCOL,
    // The candidate proved no daemon alive: the only terminals left run inside omnid.
    hostDaemonProtocols: [],
    force
  })
}

describe('managedOmnidUpdateForce', () => {
  it('keeps a bare force (CLI --force) deferring over an uncounted census', () => {
    const force = managedOmnidUpdateForce({ force: true })
    expect(force).toBe('live-terminals')
    expect(planWith(force)).toMatchObject({ action: 'defer', forceable: true })
  })

  it('lets a confirmed force (CLI --force --yes) pass once no daemon is alive', () => {
    const force = managedOmnidUpdateForce({ force: true, endInProcessTerminals: true })
    expect(force).toBe(true)
    expect(planWith(force)).toMatchObject({ action: 'proceed', preservesLiveDaemon: false })
  })

  it('ignores the confirmation without force', () => {
    expect(managedOmnidUpdateForce({ force: false, endInProcessTerminals: true })).toBe(false)
    expect(managedOmnidUpdateForce({ endInProcessTerminals: true })).toBeUndefined()
  })

  it('keeps the desktop Update anyway levels', () => {
    expect(
      managedOmnidUpdateForce({
        force: true,
        pastLiveTerminals: { incumbentVersion: 'v1', uncounted: true }
      })
    ).toBe(true)
    expect(managedOmnidUpdateForce({ pastLiveTerminals: { incumbentVersion: 'v1' } })).toBe(
      'live-terminals'
    )
  })
})
